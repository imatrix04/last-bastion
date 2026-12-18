import type { Look } from './config/appearance'
import type { AbilityId } from './config/progress'
import type { BuildKind, EnemyKind } from './config/constants'
import type { EventKind } from './config/config'
import type { Branch } from './config/turrets'

export interface Vec {
  x: number
  y: number
}

export interface Player {
  id: 0 | 1
  x: number
  y: number
  /** Direction cardinale visée pour construire (une case devant le joueur). */
  dirX: number
  dirY: number
  /** Case visée à la souris (remplace la case devant le joueur tant qu'elle est définie). */
  cursor?: { col: number; row: number } | null
  /** Cases traversées par la souris en traçant une ligne de murs : une est visée à chaque pas de simulation (plus de trou si on va vite). */
  cursorQueue?: { col: number; row: number }[]
  /** Angle de tir (vers l'ennemi le plus proche). */
  aim: number
  selected: number
  /** Compétences débloquées par ce joueur (masque de bits, voir progress.ts). */
  unlocks: number
  /** Rangs des améliorations du joueur (ordre de PERKS dans progress.ts). */
  perks: number[]
  /** Capacités actives équipées (jusqu'à 3, dans l'ordre des touches). */
  abilities: AbilityId[]
  /** Par emplacement de capacité : secondes d'effet restantes. */
  abilityOn: number[]
  /** Balles enflammées en cours (halo de feu). */
  onFire?: boolean
  /** Par emplacement de capacité : secondes de recharge restantes. */
  abilityCd: number[]
  /** Apparence : couleur libre et skin. */
  look: Look
  /** Hôte en ligne : ce joueur est piloté à distance (sa position vient du réseau). */
  remote?: boolean
  shootCd: number
  buildCd: number
  /** Or de ce joueur : il ne dépense que le sien. Les gains (monstres, vagues) sont partagés à parts égales. */
  gold: number
}

export interface Enemy {
  id: number
  kind: EnemyKind
  /** Mode live : pseudo du spectateur qui l'a fait apparaître, affiché au-dessus tant qu'il est en vie. */
  label?: string
  x: number
  y: number
  radius: number
  hp: number
  maxHp: number
  attackCd: number
  flash: number
  attacking: boolean
  /** Cap affiché (radians), lissé à partir du déplacement. */
  face: number
  /** Secondes depuis l'apparition (animation d'entrée). */
  age: number
  /** Issu de la division d'un Éclateur : récompense réduite. */
  minion: boolean
  /** Araignée : secondes avant la prochaine toile. */
  abilityCd: number
  /** Araignée : préparation du tir en cours (> 0 = elle crache, immobile). */
  cast: number
  /** Araignée : case de l'arme visée. */
  webCol: number
  webRow: number
  /** Détection de blocage : position au dernier contrôle et minuteur. */
  lx: number
  ly: number
  checkT: number
  stuck: boolean
  /** Distance parcourue depuis le dernier bruit de pas (px). */
  step: number
  /** Vitesse du dernier déplacement (px/s) : sert au joueur à anticiper son tir. */
  vx: number
  vy: number
  /** Brûlure : secondes restantes (0 = ne brûle pas) et dégâts par seconde. */
  burnT: number
  burnDps: number
  /** Onde de givre : secondes de ralentissement restantes, et sa force. */
  chillT?: number
  chillSlow?: number
  /** Stase (Tesla) : secondes de paralysie restantes (un boss est seulement ralenti), puis d'immunité. */
  stunT?: number
  stunImmune?: number
  /** Dégâts subis en plus (fusée éclairante), recalculé à chaque pas. */
  mark?: number
  /** Sauteur : secondes restantes du bond en cours (0 = au sol), durée totale, départ et arrivée (px). */
  jump: number
  jumpDur: number
  jx0: number
  jy0: number
  jx1: number
  jy1: number
}

export interface Building {
  kind: BuildKind
  col: number
  row: number
  hp: number
  maxHp: number
  cooldown: number
  angle: number
  /** Mur : 1 bois, 2 pierre, 3 bronze, 4 renforcé · pieux : 1 bois, 2 pierre, 3 renforcé · tourelle : 1 à 7 (à partir du 4, voir branch). */
  level: number
  branch: Branch
  /** Rendu seulement : rebond après une amélioration (1 → 0). */
  pop: number
  /** Rendu seulement : recul du canon après un tir (1 → 0). */
  recoil: number
  /** Canon qui a tiré en dernier (double canon) : -1 ou 1. */
  side: number
  /** Rang d'Overclocking du joueur qui l'a construit (0 = aucun, 1 à 5) : voir OVERCLOCK_LEVELS. */
  boost: number
  /** Numéro du joueur qui a posé le bâtiment (0 ou 1). Sert à compter les tourelles de chacun. */
  owner: number
  /** Tourelle : 0 = vise l'ennemi le plus proche d'elle, 1 = le plus proche de la forteresse. */
  targeting: 0 | 1
  /** Secondes restantes sous une toile d'araignée (cadence de tir réduite). */
  web: number
  /** Tesla en surcharge (hôte seulement) : monstre visé et secondes passées dessus. */
  beamId?: number
  beamT?: number
  /** Secondes avant de pouvoir réparer à nouveau ce bâtiment (hôte seulement, non transmis). */
  repairCd: number
}

export interface Bullet {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  damage: number
  /** Index dans BULLET_STYLES. */
  style: number
  /** Rayon de l'explosion à l'impact (0 = aucune). */
  splash: number
  /** Dégâts de brûlure par seconde infligés au monstre touché (0 = balle normale). */
  burn: number
  /** Qui a tiré (pour les statistiques) : 0 joueur, 1 tourelle. */
  src?: number
}

/** 0 éclat carré · 1 étincelle (traînée additive) · 2 fumée · 3 lueur additive */
export type ParticleShape = 0 | 1 | 2 | 3

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  color: string
  shape: ParticleShape
}

/** Onde de choc qui s'étend puis disparaît. */
export interface Ring {
  x: number
  y: number
  maxR: number
  life: number
  maxLife: number
  color: string
}

/** Explosion : boule de feu qui gonfle puis tourne en fumée. */
export interface Blast {
  x: number
  y: number
  /** Rayon de la boule de feu (px). */
  r: number
  life: number
  maxLife: number
  seed: number
}

/** Tache au sol qui s'estompe lentement. */
export interface Decal {
  x: number
  y: number
  size: number
  life: number
  maxLife: number
  color: string
  /** Graine pour la forme des gouttes. */
  seed: number
}

/** Toile crachée par une araignée, en vol vers une arme de défense. */
export interface Web {
  x: number
  y: number
  tx: number
  ty: number
  t: number
  dur: number
  /** Case visée (-1 : toile purement visuelle, côté joueur distant). */
  col: number
  row: number
  /** Crachat acide du Cracheur (dégâts à la tourelle) au lieu d'une toile. */
  acid: boolean
  /** Dégâts du crachat acide à la tourelle touchée. */
  damage: number
}

export interface FloatText {
  x: number
  y: number
  text: string
  color: string
  life: number
}

export type Phase = 'prep' | 'combat'

/**
 * Effet visuel à rejouer chez l'autre joueur :
 * particules ['b', x, y, couleur, nombre, vitesse, style], texte ['t', x, y, texte, couleur],
 * onde de choc ['r', x, y, couleur, rayon], flash de bouche ['m', x, y, angle, style], tache ['d', x, y, couleur, taille],
 * toile d'araignée (ou acide du Cracheur si le dernier nombre vaut 1) en vol ['w', x, y, cibleX, cibleY, acide].
 */
export type FxEvent =
  | ['b', number, number, string, number, number, number]
  | ['t', number, number, string, string]
  | ['r', number, number, string, number]
  | ['m', number, number, number, number]
  | ['d', number, number, string, number]
  | ['w', number, number, number, number, number]
  /** Explosion (boule de feu) ['x', x, y, rayon]. */
  | ['x', number, number, number]
  /** Arc électrique ['z', style, x0, y0, x1, y1, ...] : la Tesla puis chaque ennemi touché (style : voir fx.ts). */
  | ['z', ...number[]]
  /** Son : 1 impact d'un canon explosif · 2 pose d'un mur · 3 amélioration · 4 réparation · 5 pose d'une tourelle · 6 pose de pieux · 7 mort d'une créature ; suivi de la position (x, y) du son. */
  | ['s', number, number, number]

/** Un joueur veut spécialiser une tourelle ou une Tesla de niveau 3 : l'interface lui propose le choix de branche. */
export interface ChoiceRequest {
  kind: 'turret' | 'tesla'
  player: number
  col: number
  row: number
}

/** Ce que l'interface React a besoin de savoir (envoyé ~10 fois par seconde). */
export interface HudState {
  /** Or de chaque joueur. */
  golds: number[]
  wave: number
  phase: Phase
  countdown: number
  baseHp: number
  baseMax: number
  /** Ennemis vivants + ennemis restant à faire apparaître. */
  enemies: number
  kills: number
  /** Bonus d'or de l'enchaînement de la vague suivante, s'il est possible (0 sinon). */
  chain: number
  /** Mode développeur actif. */
  dev: boolean
  /** Objet de construction sélectionné par joueur. */
  selected: number[]
  /** Compétences de chaque joueur (bits) : la barre de construction grise les bâtiments verrouillés. */
  unlocks: number[]
  /** Latence réseau en ms (en ligne), 0 si inconnue. */
  ping: number
  /** Couleur de chaque joueur (pour l'interface). */
  colors: string[]
  /** Capacités actives équipées de chaque joueur, avec leur état. */
  abilities: AbilityHud[][]
}

/** Une capacité active telle que l'affiche la barre du joueur. */
export interface Flare {
  x: number
  y: number
  t: number
  dur: number
  r: number
  vuln: number
}

export interface AbilityHud {
  id: AbilityId
  /** Secondes d'effet restantes / durée totale. */
  on: number
  onMax: number
  /** Secondes de recharge restantes / recharge totale. */
  cd: number
  cdMax: number
}

export interface RunResult {
  wave: number
  kills: number
  /** Points de compétence gagnés (calculés à la fin de la partie). */
  points: number
  /** Détail du calcul, pour l'affichage. */
  score: { kills: number; waves: number; mult: number }
  /** Statistiques de la partie (voir runstats.ts). */
  stats: number[]
}

export interface GameState {
  time: number
  playerCount: 1 | 2
  players: Player[]
  enemies: Enemy[]
  bullets: Bullet[]
  particles: Particle[]
  rings: Ring[]
  blasts: Blast[]
  webs: Web[]
  /** Fusées éclairantes au sol : `t` secondes restantes sur `dur`, rayon `r`. */
  flares: Flare[]
  /** Arcs électriques de la Tesla, le temps d'un éclair : points [x0, y0, x1, y1, ...]. */
  arcs: { pts: number[]; life: number; style: number }[]
  decals: Decal[]
  texts: FloatText[]
  /** Une entrée par case (COLS * ROWS). */
  grid: (Building | null)[]
  baseHp: number
  /** Numéro de la vague en cours (0 avant la première). */
  wave: number
  phase: Phase
  /** Mode live : pas de vagues, seuls les spectateurs (et l'animation d'attente) font apparaître des monstres. */
  live: boolean
  countdown: number
  spawnQueue: EnemyKind[]
  /** Délai avant la prochaine apparition à chaque entrée (même ordre que `gates`). */
  gateTimers: number[]
  /** Points d'apparition de la prochaine vague / de la vague en cours. */
  gates: Vec[]
  /** Coût cumulé jusqu'à la forteresse, par case. */
  flow: Float32Array
  /** Champ de distance du Sauteur : les bâtiments ne comptent pas. */
  flowAir: Float32Array
  /** Événement aléatoire en cours (toute la vague), son temps écoulé (s), et l'état de l'affichage (voir events.ts). */
  event: EventKind | null
  eventAge: number
  /** Dernier événement affiché (reste le temps du fondu de sortie) et intensité de ses effets visuels (0 à 1). */
  eventShown: EventKind | null
  eventLevel: number
  /** Orage : secondes avant le prochain éclair (hôte seulement). */
  strikeCd: number
  flowDirty: boolean
  /** Statistiques de la partie (voir runstats.ts). */
  stats: number[]
  /** Nombre de monstres de la vague en cours à sa création, et instant où elle a commencé (pour l'enchaînement et la vague la plus longue). */
  waveTotal: number
  waveStart: number
  /** Terrain de la partie (voir terrain.ts) : une valeur par case, et la graine qui l'a produit (envoyée à l'invité). */
  terrain: Uint8Array
  mapSeed: number
  nextEnemyId: number
  kills: number
  /** Mode développeur : or rapide (touche F9, local et hôte). */
  dev: boolean
  /** Kills par type, dans l'ordre de KILL_KINDS (sert au calcul des points de fin de partie). */
  kstats: number[]
  gameOver: boolean
  shake: number
  /** Demande de choix de branche, à relayer à l'interface puis effacer. */
  choice: ChoiceRequest | null
  /** Hôte en ligne uniquement : effets à envoyer avec le prochain snapshot. */
  fxLog?: FxEvent[]
}
