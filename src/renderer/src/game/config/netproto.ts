import { BUILD_ORDER, COLS, ROWS, type BuildKind, type EnemyKind } from './constants'
import type { Branch } from './turrets'
import { CONTROLS, SKIP_WAVE, onBindingsChange } from './controls'
import { isHexColor, sanitizeName, skinIndex } from './appearance'
import { KILL_KINDS } from './progress'
import { STAT_COUNT } from '../runstats'
import { chainBonus } from '../update'
import { EVENT_KINDS } from '../events'
import type { FxEvent, GameState } from '../types'

/** À incrémenter à chaque changement du protocole : l'hôte refuse un client d'une autre version. */
export const PROTO_VERSION = 26
export const NET_PORT = 7777
/** Fréquence d'envoi de l'état du jeu par l'hôte : un état tous les 2 pas de simulation (60 Hz). */
export const SNAPSHOT_HZ = 30
/** Nombre de pas de simulation entre deux états envoyés. */
export const SNAPSHOT_STEPS = 2
/** L'invité affiche le monde avec ce retard (s) pour pouvoir interpoler entre deux états reçus : 3 états à 30 Hz. */
export const INTERP_DELAY = 0.1

// ------------------------------------------------------------------- entrées

/** Ce que le joueur distant envoie : des actions logiques, indépendantes de la disposition du clavier. */
export const ACTIONS = ['up', 'down', 'left', 'right', 'place', 'upgrade', 'remove', 'target', 'repairAll', 'prev', 'next', 's0', 's1', 's2', 's3', 's4', 'a0', 'a1', 'a2', 'skip'] as const
export type Action = (typeof ACTIONS)[number]
const ACTION_SET: ReadonlySet<string> = new Set(ACTIONS)

function codesFor(player: number): Record<Action, string> {
  const c = CONTROLS[player]
  return {
    up: c.up,
    down: c.down,
    left: c.left,
    right: c.right,
    place: c.place,
    upgrade: c.upgrade,
    remove: c.remove,
    target: c.target,
    repairAll: c.repairAll,
    prev: c.prev,
    next: c.next,
    s0: c.slots[0],
    s1: c.slots[1],
    s2: c.slots[2],
    s3: c.slots[3],
    s4: c.slots[4],
    a0: c.abilities[0],
    a1: c.abilities[1],
    a2: c.abilities[2],
    skip: SKIP_WAVE
  }
}

/** CODES[0] : touches du joueur 1 ; CODES[1] : touches du joueur 2. */
export const CODES: readonly Record<Action, string>[] = [codesFor(0), codesFor(1)]
// Touches modifiées dans les paramètres : on met à jour les objets en place, ils sont lus partout
onBindingsChange(() => {
  for (const p of [0, 1]) Object.assign(CODES[p], codesFor(p))
})

export function decodeInput(raw: Record<string, unknown>): { d: Action[]; p: Action[] } {
  const pick = (v: unknown): Action[] =>
    Array.isArray(v) ? v.filter((x): x is Action => typeof x === 'string' && ACTION_SET.has(x)).slice(0, ACTIONS.length) : []
  return { d: pick(raw.d), p: pick(raw.p) }
}

// ----------------------------------------------------------------- snapshots

const ENEMY_KINDS: readonly EnemyKind[] = ['grunt', 'runner', 'brute', 'boss', 'splitter', 'spider', 'rageboss', 'spitter', 'jumper']

export const enemyKindAt = (i: number): EnemyKind | undefined => ENEMY_KINDS[i]
export const buildKindAt = (i: number): BuildKind | undefined => BUILD_ORDER[i]

const MAX_ENEMIES = 500
const MAX_BULLETS = 500
const MAX_BUILDINGS = 700
const MAX_FX = 200

/** État du jeu tel que le reçoit le joueur distant (chiffres arrondis, tableaux plats). */
export interface Snap {
  t: 'snap'
  /** Temps de simulation de l'hôte (s) : régulier, c'est lui qui date l'état. */
  ts: number
  /** Graine du terrain (rochers, eau, boue) : l'invité le recrée à l'identique. */
  seed: number
  /** Bonus d'or de l'enchaînement de la vague suivante s'il est possible maintenant, sinon 0. */
  chain: number
  /** Statistiques de la partie (voir runstats.ts). */
  stats: number[]
  /** Or de chaque joueur. */
  gold: number[]
  baseHp: number
  wave: number
  /** 0 = préparation, 1 = combat */
  phase: 0 | 1
  countdown: number
  queued: number
  kills: number
  over: 0 | 1
  shake: number
  /** [x, y] */
  gates: number[][]
  /** Événement en cours : 0 = aucun, sinon 1 + index dans EVENT_KINDS. */
  ev: number
  /** Kills par type (ordre de KILL_KINDS) : sert au calcul des points de fin de partie chez l'invité. */
  kstats: number[]
  /** [x, y, angle de tir, objet sélectionné, dirX, dirY, puis pour chaque emplacement de capacité : durée active restante, recharge restante (s), puis en feu, puis colonne + 1 et ligne + 1 de la case visée à la souris (0 = aucune)] */
  players: number[][]
  /** Apparence de chaque joueur : [couleur « #rrggbb », index du chapeau, index du canon, pseudo] */
  looks: Array<[string, number, number, number, string]>
  /** [id, type, x, y, pv, pvMax, drapeaux : 1 = flash de dégâts, 2 = attaque en cours, 4 = crache une toile, 8 = en feu, 16 = en plein bond, 32 = gelé, 64 = en stase] */
  enemies: number[][]
  /** [x, y, vx, vy, style] (style : index dans BULLET_STYLES) */
  bullets: number[][]
  /** [type, col, row, pv, niveau, branche, rang d'overclocking 0 à 5, toile restante en dixièmes de seconde] */
  buildings: number[][]
  /** Fusées éclairantes : [x, y, secondes restantes, durée, rayon] */
  flares: number[][]
  fx: FxEvent[]
}

const r1 = (v: number): number => Math.round(v * 10) / 10

export function encodeSnap(state: GameState): Snap {
  const buildings: number[][] = []
  for (const b of state.grid) if (b) buildings.push([BUILD_ORDER.indexOf(b.kind), b.col, b.row, Math.ceil(b.hp), b.level, b.branch, b.boost, Math.round(b.web * 10), b.owner, b.targeting])

  return {
    t: 'snap',
    ts: Math.round(state.time * 1000) / 1000,
    seed: state.mapSeed,
    chain: chainBonus(state),
    stats: state.stats.map((v) => Math.round(v * 10) / 10),
    gold: state.players.map((p) => Math.floor(p.gold)),
    baseHp: Math.ceil(state.baseHp),
    wave: state.wave,
    phase: state.phase === 'combat' ? 1 : 0,
    countdown: r1(Math.max(0, state.countdown)),
    queued: state.spawnQueue.length,
    kills: state.kills,
    kstats: state.kstats.slice(),
    ev: state.event ? EVENT_KINDS.indexOf(state.event) + 1 : 0,
    over: state.gameOver ? 1 : 0,
    shake: r1(state.shake),
    gates: state.gates.map((g) => [Math.round(g.x), Math.round(g.y)]),
    looks: state.players.map((p): [string, number, number, number, string] => [
      p.look.color,
      skinIndex(p.look.hat),
      skinIndex(p.look.weapon),
      skinIndex(p.look.trail),
      p.look.name
    ]),
    players: state.players.map((p) => [r1(p.x), r1(p.y), Math.round(p.aim * 100) / 100, p.selected, p.dirX, p.dirY, ...p.abilityOn.flatMap((on, i) => [r1(on), r1(p.abilityCd[i])]), p.onFire ? 1 : 0, p.cursor ? p.cursor.col + 1 : 0, p.cursor ? p.cursor.row + 1 : 0]),
    flares: state.flares.map((f) => [Math.round(f.x), Math.round(f.y), r1(f.t), f.dur, f.r]),
    enemies: state.enemies.map((e) => [e.id, ENEMY_KINDS.indexOf(e.kind), r1(e.x), r1(e.y), Math.ceil(e.hp), e.maxHp, (e.flash > 0 ? 1 : 0) | (e.attacking ? 2 : 0) | (e.cast > 0 ? 4 : 0) | (e.burnT > 0 ? 8 : 0) | (e.jump > 0 ? 16 : 0) | ((e.chillT ?? 0) > 0 ? 32 : 0) | ((e.stunT ?? 0) > 0 ? 64 : 0)]),
    bullets: state.bullets.map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.style]),
    buildings,
    fx: state.fxLog ? state.fxLog.slice(0, MAX_FX) : []
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const num = (v: unknown, fallback = 0): number => (isNum(v) ? v : fallback)
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** Ne garde que les lignes bien formées (tableaux de nombres d'au moins `width` éléments). */
function rows(v: unknown, width: number, max: number): number[][] {
  if (!Array.isArray(v)) return []
  const out: number[][] = []
  for (const row of v) {
    if (out.length >= max) break
    if (Array.isArray(row) && row.length >= width && row.every(isNum)) out.push(row as number[])
  }
  return out
}

function decodeFx(v: unknown): FxEvent[] {
  if (!Array.isArray(v)) return []
  const out: FxEvent[] = []
  for (const e of v) {
    if (out.length >= MAX_FX || !Array.isArray(e)) continue
    if (e[0] === 'b' && isNum(e[1]) && isNum(e[2]) && typeof e[3] === 'string' && isNum(e[4]) && isNum(e[5])) {
      out.push(['b', e[1], e[2], e[3].slice(0, 20), clamp(e[4], 0, 60), clamp(e[5], 0, 400), clamp(Math.round(num(e[6])), 0, 3)])
    } else if (e[0] === 't' && isNum(e[1]) && isNum(e[2]) && typeof e[3] === 'string' && typeof e[4] === 'string') {
      out.push(['t', e[1], e[2], e[3].slice(0, 40), e[4].slice(0, 20)])
    } else if (e[0] === 'r' && isNum(e[1]) && isNum(e[2]) && typeof e[3] === 'string' && isNum(e[4])) {
      out.push(['r', e[1], e[2], e[3].slice(0, 20), clamp(e[4], 0, 300)])
    } else if (e[0] === 'm' && isNum(e[1]) && isNum(e[2]) && isNum(e[3]) && isNum(e[4])) {
      out.push(['m', e[1], e[2], e[3], clamp(Math.round(e[4]), 0, 5)])
    } else if (e[0] === 'x' && isNum(e[1]) && isNum(e[2]) && isNum(e[3])) {
      out.push(['x', e[1], e[2], clamp(e[3], 0, 120)])
    } else if (e[0] === 'z' && e.length >= 6 && e.length <= 22 && e.slice(1).every(isNum)) {
      out.push(['z', ...(e.slice(1) as number[])])
    } else if (e[0] === 'w' && isNum(e[1]) && isNum(e[2]) && isNum(e[3]) && isNum(e[4])) {
      out.push(['w', e[1], e[2], e[3], e[4], e[5] === 1 ? 1 : 0])
    } else if (e[0] === 's' && isNum(e[1]) && isNum(e[2]) && isNum(e[3])) {
      out.push(['s', clamp(Math.round(e[1]), 0, 7), e[2], e[3]])
    } else if (e[0] === 'd' && isNum(e[1]) && isNum(e[2]) && typeof e[3] === 'string' && isNum(e[4])) {
      out.push(['d', e[1], e[2], e[3].slice(0, 20), clamp(e[4], 0, 120)])
    }
  }
  return out
}

function decodeLooks(v: unknown): Array<[string, number, number, number, string]> {
  if (!Array.isArray(v)) return []
  const out: Array<[string, number, number, number, string]> = []
  for (const l of v.slice(0, 2)) {
    if (Array.isArray(l) && isHexColor(l[0]) && isNum(l[1]) && isNum(l[2]) && isNum(l[3])) {
      out.push([l[0].toLowerCase(), Math.round(l[1]), Math.round(l[2]), Math.round(l[3]), sanitizeName(l[4])])
    } else out.push(['', 0, 0, 0, ''])
  }
  return out
}

/** Valide un message reçu du réseau ; renvoie null s'il est inutilisable. */
export function decodeSnap(raw: Record<string, unknown>): Snap | null {
  if (raw.t !== 'snap') return null
  const players = rows(raw.players, 6, 2)
  if (players.length < 2) return null
  return {
    t: 'snap',
    ts: num(raw.ts),
    seed: Math.max(0, Math.floor(num(raw.seed))),
    chain: Math.max(0, Math.min(100000, Math.floor(num(raw.chain)))),
    stats: Array.isArray(raw.stats) && raw.stats.length === STAT_COUNT ? raw.stats.map((v) => Math.max(0, num(v))) : [],
    gold: Array.isArray(raw.gold) ? raw.gold.slice(0, 2).map((v) => Math.max(0, num(v))) : [],
    baseHp: num(raw.baseHp),
    wave: num(raw.wave),
    phase: raw.phase === 1 ? 1 : 0,
    countdown: num(raw.countdown),
    queued: clamp(num(raw.queued), 0, 100000),
    kills: num(raw.kills),
    kstats: Array.isArray(raw.kstats) ? raw.kstats.slice(0, KILL_KINDS.length).map((v) => Math.max(0, num(v))) : [],
    ev: clamp(Math.round(num(raw.ev)), 0, EVENT_KINDS.length),
    over: raw.over === 1 ? 1 : 0,
    shake: clamp(num(raw.shake), 0, 1),
    gates: rows(raw.gates, 2, 8),
    players,
    looks: decodeLooks(raw.looks),
    enemies: rows(raw.enemies, 7, MAX_ENEMIES),
    bullets: rows(raw.bullets, 5, MAX_BULLETS),
    buildings: rows(raw.buildings, 9, MAX_BUILDINGS),
    flares: rows(raw.flares, 5, 8),
    fx: decodeFx(raw.fx)
  }
}

// ------------------------------------------------------- choix d'une branche

/** L'invité a choisi la branche d'une tourelle ou d'une Tesla de niveau 3 (le pop-up est chez lui, l'hôte valide). */
export function decodePick(raw: Record<string, unknown>): { col: number; row: number; branch: Branch } | null {
  const { c, r, b } = raw
  if (!isNum(c) || !isNum(r) || !Number.isInteger(c) || !Number.isInteger(r)) return null
  if (b !== 1 && b !== 2 && b !== 3) return null
  return { col: c, row: r, branch: b }
}

// ----------------------------------------------------- position, mesure de latence

/** Position du joueur distant, décidée chez lui (l'hôte vérifie avant d'accepter). */
export function decodePose(raw: Record<string, unknown>): { x: number; y: number; dirX: number; dirY: number; cursor: { col: number; row: number } | null; path: { col: number; row: number }[] } | null {
  const { x, y, dx, dy, cc, cr, cp } = raw
  if (!isNum(x) || !isNum(y)) return null
  const dir = (v: unknown): number => (v === -1 || v === 1 ? v : 0)
  // Case visée à la souris (absente = on vise devant le perso)
  const cursor = isNum(cc) && isNum(cr) && Number.isInteger(cc) && Number.isInteger(cr) && cc >= 0 && cr >= 0 && cc < COLS && cr < ROWS ? { col: cc, row: cr } : null
  // Cases traversées par la souris depuis le dernier envoi (tracé de murs) : paires colonne, ligne
  const path: { col: number; row: number }[] = []
  if (Array.isArray(cp)) {
    for (let i = 0; i + 1 < cp.length && path.length < MAX_PATH; i += 2) {
      const c = cp[i]
      const r = cp[i + 1]
      if (isNum(c) && isNum(r) && Number.isInteger(c) && Number.isInteger(r) && c >= 0 && r >= 0 && c < COLS && r < ROWS) path.push({ col: c, row: r })
    }
  }
  return { x, y, dirX: dir(dx), dirY: dir(dy), cursor, path }
}

/** Nombre maximal de cases d'un tracé par message (et dans la file d'un joueur). */
export const MAX_PATH = 40

/** Mesure de latence : l'invité envoie son horloge `c` et la latence qu'il a mesurée `r` (ms), l'hôte renvoie `c` tel quel. */
export function decodePing(raw: Record<string, unknown>): { c: number; r: number } | null {
  if (!isNum(raw.c)) return null
  return { c: raw.c, r: clamp(num(raw.r), 0, 5000) }
}
