import { session, type SessionEvent } from '../net'
import { applyBranch } from './build'
import { BASE, BUILD_ORDER, COLS, HEIGHT, ROWS, STEP, WIDTH, type EnemyKind } from './config/constants'
import { spawnEnemy } from './waves'
import type { Branch } from './config/turrets'
import { ClientView, LOCAL_ID } from './clientView'
import { Input } from './input'
import {
  ACTIONS,
  CODES,
  MAX_PATH,
  SNAPSHOT_STEPS,
  decodeInput,
  decodePick,
  decodePing,
  decodePose,
  decodeSnap,
  encodeSnap,
  type Action
} from './config/netproto'
import './audio'
import { abilityHud } from './abilities'
import { emptyLoadout, scoreRun, type Loadout } from './config/progress'
import { HostInput, RemoteInput } from './remoteInput'
import { biomeIndex } from './biomes'
import { BIOMES } from './config/config'
import { GFX } from './config/graphics'
import { createBackground, render, type LiveAlert } from './render'
import { createState } from './state'
import type { ChoiceRequest, GameState, HudState, RunResult } from './types'
import { EVENT_KINDS } from './events'
import { acceptRemotePose, chainBonus, devClearWave, devForceEvent, devLaunchWave, devSetWave, step } from './update'
import { CONTROLS, DEV_ENABLED, SKIP_WAVE, type InputLike } from './config/controls'

export interface GameCallbacks {
  onHud(hud: HudState): void
  onGameOver(result: RunResult): void
  /** Un joueur local veut spécialiser une tourelle de niveau 2 : afficher le pop-up de choix. */
  onChoice(request: ChoiceRequest): void
}

/**
 * local  : une seule machine (solo, ou 2 joueurs sur le même clavier)
 * host   : simule le jeu et envoie l'état au joueur distant (contrôle le joueur 1)
 * client : n'affiche que l'état reçu de l'hôte et lui envoie ses touches (contrôle le joueur 2)
 */
export type GameMode = 'local' | 'host' | 'client'

/** Boucle de jeu : pas fixe de 1/60 s pour la simulation, rendu à chaque image. */
/** Durée de l'annonce d'un nouveau biome (s). */
const BANNER_SECONDS = 5
/** Mode live : durée d'une annonce de cadeau (s) et nombre maximal d'annonces en attente. */
const ALERT_SECONDS = 3
const MAX_ALERTS = 4
/** Mode live : nombre maximal d'ennemis à l'écran, pour que les likes ne fassent pas ramer le jeu. */
const LIVE_ENEMY_CAP = 80

/** Cases traversées de `from` (exclue) à `to` (incluse), en ligne droite (Bresenham). */
function cellsBetween(from: { col: number; row: number }, to: { col: number; row: number }): { col: number; row: number }[] {
  const out: { col: number; row: number }[] = []
  let c = from.col
  let r = from.row
  const dc = Math.abs(to.col - c)
  const dr = Math.abs(to.row - r)
  const sc = c < to.col ? 1 : -1
  const sr = r < to.row ? 1 : -1
  let err = dc - dr
  while (c !== to.col || r !== to.row) {
    const e2 = 2 * err
    if (e2 > -dr) {
      err -= dr
      c += sc
    }
    if (e2 < dc) {
      err += dc
      r += sr
    }
    out.push({ col: c, row: r })
  }
  return out
}

export class Game {
  private state: GameState
  private input = new Input()
  private remote = new RemoteInput()
  private sim: InputLike
  private view: ClientView | null = null
  private unsubscribe: (() => void) | null = null
  private ctx: CanvasRenderingContext2D
  /** Fonds pré-rendus par biome, biome affiché, précédent (pour le fondu), avancement du fondu et de l'annonce (secondes, -1 = pas d'annonce). */
  private bgs = new Map<number, HTMLCanvasElement>()
  private biome = 0
  private prevBiome = 0
  private fade = 1
  private bannerT = -1
  /** Annonces du mode live en attente (la première est affichée) et son avancement (secondes). */
  private alerts: { alert: Omit<LiveAlert, 'progress'> }[] = []
  private alertT = 0
  private raf = 0
  private last = 0
  private acc = 0
  private hudTimer = 0
  private snapTimer = 0
  private stepsSinceSnap = 0
  private pingTimer = 0
  private peerPing = 0
  private lastDown = ''
  private paused = false
  private ended = false
  private scale = 1
  private observer: ResizeObserver

  constructor(
    private canvas: HTMLCanvasElement,
    playerCount: 1 | 2,
    private mode: GameMode,
    /** Compétences, améliorations et apparence du joueur de cette machine : [joueur 1, joueur 2 au même clavier]. */
    loadouts: Loadout[],
    private callbacks: GameCallbacks
  ) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D indisponible')
    this.ctx = ctx
    // Local : les deux joueurs partagent la sauvegarde. En ligne : chacun a les siennes (l'hôte est le joueur 1, l'invité le joueur 2).
    const own = loadouts[0]
    const sets = mode === 'local' ? [own, loadouts[1] ?? own] : mode === 'host' ? [own, session.peerLoadout] : [emptyLoadout(0), own]
    this.state = createState(mode === 'local' ? playerCount : 2, sets)
    this.sim = this.input

    if (mode === 'host') {
      this.state.fxLog = []
      // Le joueur 2 décide de sa position (envoyée par son PC, vérifiée ici) : on ne le déplace pas avec ses touches.
      this.state.players[1].remote = true
      this.sim = new HostInput(this.input, this.remote)
    } else if (mode === 'client') {
      this.view = new ClientView(this.state)
    }
    if (mode !== 'local') this.unsubscribe = session.subscribe(this.onSession)
    // Un nouveau jeu côté hôte : le joueur distant (déjà connecté) doit passer à l'écran de jeu.
    if (mode === 'host' && session.peerReady) session.send({ t: 'start' })

    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    this.resize()

    canvas.addEventListener('mousemove', this.onMouseMove)
    canvas.addEventListener('mouseleave', this.onMouseLeave)
    canvas.addEventListener('mousedown', this.onMouseDown)
    canvas.addEventListener('contextmenu', this.onContextMenu)
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
    window.addEventListener('mouseup', this.onMouseUp)
  }

  /** Clic sur une case de la barre de construction : même effet que la touche du numéro (`keyIndex` = jeu de touches du joueur). */
  selectBuild(keyIndex: number, slot: number): void {
    const code = CONTROLS[keyIndex]?.slots[slot]
    if (code) this.input.tap(code)
  }

  /** Lance la vague suivante (ou l'enchaîne) : même effet que la touche. */
  skipWave(): void {
    this.input.tap(SKIP_WAVE)
  }

  /** Bouton « Tout réparer » de la barre de construction : même effet que la touche. */
  repairAll(keyIndex: number): void {
    const code = CONTROLS[keyIndex]?.repairAll
    if (code) this.input.tap(code)
  }

  // ------------------------------------------------------------------- souris

  /** Position de la souris (pixels de la fenêtre) quand elle est sur le jeu, et visée à la souris active (sinon on vise devant le perso). */
  private mouse: { x: number; y: number } | null = null
  private mouseActive = false
  private lastCursor = ''
  /** Dernière case survolée avec le clic gauche tenu, et (invité) cases traversées pas encore envoyées à l'hôte, en paires colonne, ligne. */
  private lastCell: { col: number; row: number } | null = null
  private pendingPath: number[] = []

  private onMouseMove = (e: MouseEvent): void => {
    this.mouse = { x: e.clientX, y: e.clientY }
    this.mouseActive = true
  }

  private onMouseLeave = (): void => {
    this.mouse = null
  }

  private onMouseDown = (e: MouseEvent): void => {
    this.mouse = { x: e.clientX, y: e.clientY }
    this.mouseActive = true
    if (e.button === 1) e.preventDefault() // pas de défilement automatique au clic milieu
    this.input.mouseDown(e.button)
  }

  private onMouseUp = (e: MouseEvent): void => {
    this.input.mouseUp(e.button)
  }

  /** Molette : objet de construction précédent / suivant (comme les touches Q et E), en sautant ce qui n'est pas débloqué. */
  private onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    const now = performance.now()
    // Une molette de souris envoie plusieurs crans d'un coup, un pavé tactile des dizaines d'événements : un cran tous les 90 ms au plus.
    if (e.deltaY === 0 || now - this.lastWheel < 90) return
    this.lastWheel = now
    this.input.tap(e.deltaY > 0 ? CONTROLS[0].next : CONTROLS[0].prev)
  }
  private lastWheel = 0

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault()
  }

  /** Case survolée par la souris, ou null (hors du jeu, hors de la carte). */
  private hoveredCell(): { col: number; row: number } | null {
    if (!this.mouse) return null
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const col = Math.floor(((this.mouse.x - rect.left) / rect.width) * COLS)
    const row = Math.floor(((this.mouse.y - rect.top) / rect.height) * ROWS)
    return col >= 0 && row >= 0 && col < COLS && row < ROWS ? { col, row } : null
  }

  /**
   * Tracé de murs : clic gauche tenu, la souris glisse de case en case. Toutes les cases traversées (même si la souris va vite)
   * sont visées à tour de rôle par la simulation : chez l'hôte via la file du joueur, chez l'invité via le message de position.
   */
  private trackStroke(me: GameState['players'][number]): void {
    const cell = me.cursor ?? null
    const kind = BUILD_ORDER[me.selected]
    const last = this.lastCell
    this.lastCell = cell && this.input.mouseHeld(0) ? cell : null
    if (!cell || !last || !this.input.mouseHeld(0) || (kind !== 'barricade' && kind !== 'spikes')) return
    if (last.col === cell.col && last.row === cell.row) return
    const cells = cellsBetween(last, cell)
    if (this.mode === 'client') {
      for (const c of cells) if (this.pendingPath.length < MAX_PATH * 2) this.pendingPath.push(c.col, c.row)
      this.view?.markPose()
    } else {
      const queue = (me.cursorQueue ??= [])
      for (const c of cells) if (queue.length < MAX_PATH) queue.push(c)
    }
  }

  /** La souris vise pour le joueur de cette machine ; une touche de construction du clavier rend la main au perso. */
  private updateCursor(): void {
    if (this.input.buildKeyUsed) {
      this.input.buildKeyUsed = false
      this.mouseActive = false
    }
    const me = this.state.players[this.mode === 'client' ? LOCAL_ID : 0]
    me.cursor = this.mouseActive && this.input.enabled ? this.hoveredCell() : null
    this.trackStroke(me)
    const key = me.cursor ? `${me.cursor.col},${me.cursor.row}` : ''
    if (key !== this.lastCursor) {
      this.lastCursor = key
      this.view?.markPose()
    }
  }

  start(): void {
    this.callbacks.onHud(this.hud())
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  /** En local la pause fige le jeu. En ligne on ne peut pas figer l'autre joueur : le jeu continue, les touches sont juste ignorées. */
  setPaused(paused: boolean): void {
    this.paused = paused && this.mode === 'local'
    this.input.enabled = !paused
    this.input.reset()
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    this.canvas.removeEventListener('mousemove', this.onMouseMove)
    this.canvas.removeEventListener('mouseleave', this.onMouseLeave)
    this.canvas.removeEventListener('mousedown', this.onMouseDown)
    this.canvas.removeEventListener('contextmenu', this.onContextMenu)
    this.canvas.removeEventListener('wheel', this.onWheel)
    window.removeEventListener('mouseup', this.onMouseUp)
    this.input.dispose()
    this.unsubscribe?.()
  }

  private onSession = (event: SessionEvent): void => {
    if (this.mode === 'host') {
      if (event.type === 'message' && event.msg.t === 'in') this.remote.apply(decodeInput(event.msg))
      else if (event.type === 'message' && event.msg.t === 'pick') this.onRemotePick(event.msg)
      else if (event.type === 'message' && event.msg.t === 'pos') this.onRemotePose(event.msg)
      else if (event.type === 'message' && event.msg.t === 'ping') this.onPing(event.msg)
      else if (event.type === 'ready') {
        this.state.players[1].unlocks = session.peerLoadout.unlocks // ses compétences ont pu changer
        this.state.players[1].perks = session.peerLoadout.perks.slice()
        this.state.players[1].abilities = session.peerLoadout.abilities.slice()
        this.state.players[1].look = { ...session.peerLoadout.look }
        session.send({ t: 'start' }) // le joueur 2 revient en pleine partie
      }
      else if (event.type === 'left') this.remote.clear()
    } else if (this.mode === 'client' && event.type === 'message') {
      if (event.msg.t === 'snap') {
        const snap = decodeSnap(event.msg)
        if (snap) this.view?.apply(snap)
      } else if (event.msg.t === 'pong' && typeof event.msg.c === 'number' && this.view) {
        // Latence aller-retour, lissée pour que l'affichage ne saute pas
        const sample = performance.now() - event.msg.c
        if (sample >= 0 && sample < 10000) this.view.rtt = this.view.rtt === 0 ? sample : this.view.rtt * 0.7 + sample * 0.3
      }
    }
  }

  /** Position annoncée par le joueur distant : acceptée si plausible (voir acceptRemotePose). */
  private onRemotePose(msg: Record<string, unknown>): void {
    const pose = decodePose(msg)
    if (!pose || this.ended) return
    const remote = this.state.players[1]
    remote.cursor = pose.cursor
    if (pose.path.length > 0) {
      const queue = (remote.cursorQueue ??= [])
      for (const c of pose.path) if (queue.length < MAX_PATH) queue.push(c)
    }
    acceptRemotePose(this.state, this.state.players[1], pose.x, pose.y, pose.dirX, pose.dirY)
  }

  /** Mesure de latence : on renvoie l'horloge de l'invité telle quelle, et on retient la latence qu'il a mesurée. */
  private onPing(msg: Record<string, unknown>): void {
    const ping = decodePing(msg)
    if (!ping) return
    this.peerPing = ping.r
    session.send({ t: 'pong', c: ping.c })
  }

  /** Le joueur distant (joueur 2) a choisi la branche d'une tourelle ou d'une Tesla : l'hôte vérifie puis applique. */
  private onRemotePick(msg: Record<string, unknown>): void {
    const pick = decodePick(msg)
    if (pick && !this.ended) applyBranch(this.state, pick.col, pick.row, pick.branch, this.state.players[1])
  }

  /** Choix de branche fait dans le pop-up (local, hôte ou invité). */
  pickBranch(request: ChoiceRequest, branch: Branch): void {
    if (this.mode === 'client') {
      session.send({ t: 'pick', c: request.col, r: request.row, b: branch })
    } else if (!this.ended) {
      applyBranch(this.state, request.col, request.row, branch, this.state.players[request.player])
    }
  }

  /** Outils de développement (menu DEV, `npm run dev` seulement) : jamais pour l'invité, la partie appartient à l'hôte. */
  dev(action: 'jump' | 'launch' | 'clear' | 'event', value = 0): void {
    if (!DEV_ENABLED || this.mode === 'client' || this.ended) return
    if (action === 'jump') devSetWave(this.state, value)
    else if (action === 'event') devForceEvent(this.state, EVENT_KINDS[value])
    else if (action === 'launch') devLaunchWave(this.state)
    else devClearWave(this.state)
  }

  /** Mode live : fait apparaître un petit monstre aux entrées, avec le pseudo de son « parrain » (affiché au-dessus tant qu'il vit) (hôte / local seulement, avec un plafond d'ennemis à l'écran). */
  spawnLive(kind: EnemyKind, name?: string, cap = LIVE_ENEMY_CAP): boolean {
    if (this.mode === 'client' || this.ended || this.paused || this.state.enemies.length >= cap) return false
    spawnEnemy(this.state, kind)
    if (name) this.state.enemies[this.state.enemies.length - 1].label = name
    return true
  }

  /** Mode live : affiche une annonce à l'écran (comme celle d'un nouveau biome). Les annonces s'enchaînent, la file est plafonnée. */
  announceLive(label: string, title: string, subtitle: string, color: string): void {
    if (this.mode === 'client' || this.alerts.length >= MAX_ALERTS) return
    this.alerts.push({ alert: { label, title, subtitle, color } })
  }

  /** Mode live : plus de vagues ni de compte à rebours, on reste en combat permanent. */
  enableLive(): void {
    if (this.mode === 'client') return
    this.state.live = true
    this.state.phase = 'combat'
    this.state.wave = Math.max(1, this.state.wave)
    this.state.spawnQueue = []
    this.state.countdown = 0
  }

  /** Résolution interne adaptée à la taille réelle affichée (écrans HiDPI, plein écran). */
  private resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const wanted = (rect.width * dpr) / WIDTH
    const scale = Math.min(GFX.maxScale, Math.max(1, Math.round(wanted * 4) / 4))
    if (scale === this.scale && this.canvas.width === Math.round(WIDTH * scale)) return
    this.scale = scale
    this.canvas.width = Math.round(WIDTH * scale)
    this.canvas.height = Math.round(HEIGHT * scale)
    this.bgs.clear()
  }

  /** Fonds pré-rendus, un par biome (créés à la demande, refaits quand la taille d'affichage change). */
  private backgroundOf(biome: number): HTMLCanvasElement {
    let bg = this.bgs.get(biome)
    if (!bg) {
      bg = createBackground(this.scale, BIOMES.list[biome])
      this.bgs.set(biome, bg)
    }
    return bg
  }

  /** Le biome suit la vague : à chaque changement, fondu vers le nouveau fond et annonce. */
  private updateBiome(dt: number): void {
    const next = biomeIndex(this.state.wave)
    if (next !== this.biome) {
      this.prevBiome = this.biome
      this.biome = next
      this.fade = 0
      this.bannerT = 0
    }
    this.fade = Math.min(1, this.fade + dt / BIOMES.fadeSeconds)
    if (this.bannerT >= 0) {
      this.bannerT += dt
      if (this.bannerT >= BANNER_SECONDS) this.bannerT = -1
    }
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now

    this.updateCursor()
    if (this.mode === 'client') this.frameClient(dt)
    else this.frameSim(dt)

    this.updateBiome(dt)
    this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0)
    render(this.ctx, this.state, this.backgroundOf(this.biome), {
      prevBg: this.fade < 1 ? this.backgroundOf(this.prevBiome) : null,
      fade: this.fade,
      banner: this.bannerT >= 0 ? { index: this.biome + 1, biome: BIOMES.list[this.biome], progress: this.bannerT / BANNER_SECONDS } : null,
      alert: this.alerts.length > 0 ? { ...this.alerts[0].alert, progress: this.alertT / ALERT_SECONDS } : null
    })
    // Les annonces live défilent une par une (file d'attente), même en pause.
    if (this.alerts.length > 0) {
      this.alertT += dt
      if (this.alertT >= ALERT_SECONDS) {
        this.alerts.shift()
        this.alertT = 0
      }
    }
  }

  /** Local et hôte : la simulation tourne ici. */
  private frameSim(dt: number): void {
    if (!this.paused && !this.ended) {
      this.acc += dt
      while (this.acc >= STEP) {
        step(this.state, STEP, this.sim)
        this.input.endStep()
        this.remote.endStep()
        this.acc -= STEP
        // Un état tous les SNAPSHOT_STEPS pas : l'intervalle est régulier dans le temps de simulation, l'invité s'en sert pour dater l'affichage.
        if (this.mode === 'host' && ++this.stepsSinceSnap >= SNAPSHOT_STEPS) {
          this.stepsSinceSnap = 0
          this.sendSnapshot()
        }
        if (this.state.gameOver) break
      }
    }

    // Demande de choix de branche : en ligne, celles du joueur 2 sont traitées chez lui.
    const choice = this.state.choice
    if (choice) {
      this.state.choice = null
      if (this.mode !== 'host' || choice.player === 0) this.callbacks.onChoice(choice)
    }

    // Partie finie : plus de pas de simulation, on continue d'envoyer l'état (2 fois par seconde) pour que l'invité voie la fin.
    if (this.mode === 'host' && this.ended) {
      this.snapTimer += dt
      if (this.snapTimer >= 0.5) {
        this.snapTimer = 0
        this.sendSnapshot()
      }
    }
    this.updateHud(dt, this.state.gameOver)
  }

  /** Joueur distant : envoie ses touches, lisse l'état reçu. */
  private frameClient(dt: number): void {
    const view = this.view
    if (!view) return
    view.update(dt, this.input)
    // Tourelle niveau 2 visée : le pop-up s'ouvre ici, l'hôte n'est prévenu qu'au moment du choix.
    let skip: Action | null = null
    if (this.input.wasPressed(CODES[0].upgrade)) {
      const request = view.choiceRequest()
      if (request) {
        this.callbacks.onChoice(request)
        skip = 'upgrade'
      }
    }
    // La position (et la case visée) part avant les actions : l'hôte doit connaître la cible quand il traite le clic.
    const path = this.pendingPath
    const pose = view.poseDue(path.length > 0)
    if (pose) {
      session.send({ t: 'pos', x: Math.round(pose.x * 10) / 10, y: Math.round(pose.y * 10) / 10, dx: pose.dirX, dy: pose.dirY, cc: pose.cursor ? pose.cursor.col : -1, cr: pose.cursor ? pose.cursor.row : -1, cp: path })
      this.pendingPath = []
    }
    this.sendInput(skip)
    this.pingTimer -= dt
    if (this.pingTimer <= 0) {
      this.pingTimer = 1
      session.send({ t: 'ping', c: performance.now(), r: Math.round(view.rtt) })
    }
    this.input.endStep()
    this.updateHud(dt, view.gameOver)
  }

  /** L'hôte envoie l'état du jeu SNAPSHOT_HZ fois par seconde (voir frameSim). */
  private sendSnapshot(): void {
    const log = this.state.fxLog
    if (!session.peerReady) {
      if (log) log.length = 0
      return
    }
    session.send(encodeSnap(this.state), true)
    if (log) log.length = 0
  }

  /** Le joueur distant n'envoie que les changements : touches maintenues, et appuis rapides. */
  private sendInput(skip: Action | null): void {
    const down: Action[] = []
    const pressed: Action[] = []
    for (const action of ACTIONS) {
      const code = CODES[0][action]
      if (this.input.isDown(code)) down.push(action)
      if (action !== skip && this.input.wasPressed(code)) pressed.push(action)
    }
    const key = down.join(',')
    if (key === this.lastDown && pressed.length === 0) return
    this.lastDown = key
    session.send({ t: 'in', d: down, p: pressed })
  }

  private updateHud(dt: number, over: boolean): void {
    if (over && !this.ended) {
      this.ended = true
      this.callbacks.onHud(this.hud())
      const score = scoreRun(this.state.kstats, this.state.wave)
      this.callbacks.onGameOver({ wave: this.state.wave, kills: this.state.kills, points: score.total, score, stats: this.state.stats.slice() })
      return
    }
    if (this.ended) return
    this.hudTimer -= dt
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1
      this.callbacks.onHud(this.hud())
    }
  }

  private hud(): HudState {
    if (this.view) return this.view.hud()
    const s = this.state
    return {
      golds: s.players.map((p) => p.gold),
      wave: s.wave,
      phase: s.phase,
      countdown: Math.ceil(Math.max(0, s.countdown)),
      baseHp: Math.ceil(s.baseHp),
      baseMax: BASE.maxHp,
      enemies: s.enemies.length + s.spawnQueue.length,
      kills: s.kills,
      chain: chainBonus(s),
      dev: s.dev,
      selected: s.players.map((p) => p.selected),
      unlocks: s.players.map((p) => p.unlocks),
      ping: Math.round(this.peerPing),
      colors: s.players.map((p) => p.look.color),
      abilities: s.players.map((p) => abilityHud(p))
    }
  }
}
