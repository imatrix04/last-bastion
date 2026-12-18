/**
 * ╔══════════════════════════════════════════════════════════════════════════╗
 * ║  ÉQUILIBRAGE : tous les chiffres modifiables du jeu sont ici.            ║
 * ╚══════════════════════════════════════════════════════════════════════════╝
 *
 * Sommaire
 *   1. Partie            or de départ, compte à rebours, forteresse, carte
 *   2. Joueur            statistiques de base, visée
 *   3. Vagues            composition, difficulté, entrées, récompenses
 *   4. Ennemis           PV, vitesse, dégâts, récompense
 *   5. Constructions     murs, pieux, tourelle (prix de pose)
 *   6. Tourelles         niveaux 1 à 10, branches, évolutions
 *   7. Technologies      Overclocking, toile d'araignée
 *   8. Compétences       prix de l'arbre de compétences et des améliorations du joueur
 *   9. Points de fin de partie
 *  10. Mode développeur
 *  11. Biomes           décor de la carte, qui change toutes les 5 vagues
 *
 * Ce fichier ne contient que des données (aucune logique) : le reste du code les lit.
 * Les noms, descriptions et textes affichés restent dans les fichiers d'origine
 * (progress.ts pour l'arbre de compétences, constants.ts pour les noms d'ennemis...).
 */
import type { EnemyDef, EnemyKind, SpikeLevel, WallTier } from './constants'
import type { TurretBranchDef, TurretLevel } from './turrets'
import type { TeslaBranchDef, TeslaTier } from './teslas'

// ───────────────────────────────────────────────────────────── 1. PARTIE

/** Carte : grille de COLS × ROWS cases de TILE px (32 × 18 × 40 = 1280 × 720). Ne change pas l'équilibrage, mais la taille du monde. */
export const WORLD = { tile: 40, cols: 32, rows: 18 }

/** La forteresse à défendre (3 × 3 cases, au centre de la carte). */
export const BASE_CONFIG = { col: 15, row: 7, cols: 3, rows: 3, maxHp: 1200 }

export const GAME = {
  /** Or au début d'une partie. */
  startGold: 120,
  /** Secondes avant la première vague. */
  firstPrep: 40,
  /** Secondes entre deux vagues. */
  prepTime: 20,
  /** Secondes entre deux constructions quand on maintient la touche. */
  buildRepeat: 0.14,
  /** Distance (en cases) à laquelle un joueur en ligne peut choisir la branche d'une tourelle. */
  pickReach: 3,
  /** Distance maximale (en cases) entre le joueur et la case visée à la souris pour construire, améliorer ou détruire. */
  mouseReach: 5,
  /** Rayon (en cases) de la réparation en masse autour du joueur. */
  repairAllReach: 6,
  /**
   * Réparation : chaque réparation rend `fraction` des PV max du bâtiment (0,5 = 50 %), pour le même prix proportionnel,
   * puis la case est en recharge `cooldown` secondes (on ne peut pas répéter la même case en boucle).
   */
  repair: { fraction: 0.5, cooldown: 4 }
}

// ───────────────────────────────────────────────────────────── 2. JOUEUR

/** Statistiques de base du soldat (avant les améliorations de l'arbre de compétences). */
export const PLAYER_CONFIG = {
  radius: 13,
  /** px/s */
  speed: 150,
  /** Tirs par seconde. */
  fireRate: 2,
  damage: 12,
  /** px */
  range: 250,
  /** px/s */
  bulletSpeed: 620
}

export const PLAYER_AIM = {
  /** Dispersion des tirs sans amélioration « Précision » (radians, total : ±moitié). */
  spread: 0.08,
  /** Part de dispersion retirée par la Précision au rang maximum (0,5 = −50 %). */
  spreadReductionAtMax: 0.5
}

export const PLAYER_COLORS = ['#4fc3f7', '#f06292']

// ───────────────────────────────────────────────────────────── 3. VAGUES

export const WAVES = {
  /** Multiplicateur du nombre de monstres à deux joueurs. */
  twoPlayerMult: 1.6,
  /** Rôdeurs : base + vague × perWave. */
  grunts: { base: 5, perWave: 2.2 },
  /** Autres monstres : apparaissent à partir de `from`, `base` au début puis `perWave` de plus par vague. */
  runners: { from: 3, base: 1, perWave: 1.5 },
  splitters: { from: 7, base: 1, perWave: 1.2 },
  brutes: { from: 11, base: 1, perWave: 0.8 },
  spiders: { from: 13, base: 1, perWave: 0.7 },
  spitters: { from: 9, base: 1, perWave: 0.5 },
  jumpers: { from: 6, base: 1, perWave: 1.2 },
  /** Un Colosse toutes les `every` vagues, et `vague / per` Colosses (arrondi au-dessus). */
  boss: { every: 5, per: 10 },
  /** Aux vagues multiples de `every`, le Colosse est remplacé par sa version enragée (même nombre). */
  rageBoss: { every: 10 },
  /** PV des monstres : ×(1 + (vague − première apparition du type) × hpGrowth) : la hausse commence à l'arrivée de chaque monstre (voir FIRST_WAVE dans waves.ts). */
  hpGrowth: 0.2,
  /** Dégâts des monstres : ×(1 + (vague − première apparition du type) × dmgGrowth), comme les PV. */
  dmgGrowth: 0.1,
  /** Intervalle d'apparition PAR ENTRÉE : max(min, base − vague × perWave) secondes. */
  spawn: { base: 1.5, perWave: 0.05, min: 0.1 },
  /** Nombre d'entrées selon la vague : { jusqu'à la vague (incluse), nombre d'entrées }. Au-delà : `maxGates`. */
  gates: [
    { upToWave: 2, count: 1 },
    { upToWave: 5, count: 2 },
    { upToWave: 8, count: 3 },
    { upToWave: 12, count: 4 },
    { upToWave: 17, count: 6 }
  ],
  maxGates: 8,
  /** Fin de vague : or = goldBase + vague × goldPerWave ; la forteresse récupère `baseHeal` de ses PV max. */
  reward: { goldBase: 30, goldPerWave: 12, baseHeal: 0.1 },
  /** Lancer la vague avant la fin du compte à rebours : or par seconde restante. */
  skipBonusPerSecond: 2,
  /** Enchaîner la vague suivante quand il ne reste que `threshold` des monstres : bonus d'or = temps de préparation × bonus par seconde × `mult`. */
  chain: { threshold: 0.2, mult: 2 }
}

// ───────────────────────────────────────────────────────────── 4. ENNEMIS

/** hp : PV (avant la hausse par vague) · speed : px/s · damage : par coup · interval : secondes entre deux coups · reward : or. */
export const ENEMY_STATS: Record<EnemyKind, EnemyDef> = {
  grunt: { nameKey: 'enemy.grunt', hp: 50, speed: 62, radius: 11, damage: 10, interval: 0.9, reward: 8, color: '#8bc34a' },
  runner: { nameKey: 'enemy.runner', hp: 35, speed: 115, radius: 9, damage: 8, interval: 0.7, reward: 10, color: '#ffb74d' },
  brute: { nameKey: 'enemy.brute', hp: 400, speed: 40, radius: 15, damage: 38, interval: 1.3, reward: 36, color: '#ba68c8' },
  splitter: { nameKey: 'enemy.splitter', hp: 240, speed: 46, radius: 14, damage: 25, interval: 1.2, reward: 16, color: '#26c6a2' },
  spider: { nameKey: 'enemy.spider', hp: 210, speed: 72, radius: 15, damage: 14, interval: 0.9, reward: 24, color: '#9c2a4a' },
  jumper: { nameKey: 'enemy.jumper', hp: 90, speed: 80, radius: 10, damage: 12, interval: 0.8, reward: 16, color: '#f48fb1' },
  spitter: { nameKey: 'enemy.spitter', hp: 140, speed: 52, radius: 12, damage: 6, interval: 1, reward: 22, color: '#b2ff59' },
  rageboss: { nameKey: 'enemy.rageboss', hp: 3600, speed: 40, radius: 21, damage: 140, interval: 1.1, reward: 600, color: '#8e0000' },
  boss: { nameKey: 'enemy.boss', hp: 1300, speed: 32, radius: 18, damage: 90, interval: 1.6, reward: 220, color: '#e53935' }
}

// ───────────────────────────────────────────────────────────── 5. CONSTRUCTIONS

/** Mur en bois (niveau 1 de la barricade). */
export const WALL_BASE = { cost: 15, hp: 180, breakCost: 5 }

/** Niveaux de mur à partir du niveau 2 (débloqués par l'arbre de compétences). cost : prix pour atteindre ce niveau. */
export const WALL_TIERS: readonly WallTier[] = [
  { nameKey: 'tier.stone', cost: 45, hp: 340, breakCost: 14, unlock: 'stone', debris: '#a9afbd' },
  { nameKey: 'tier.bronze', cost: 60, hp: 650, breakCost: 19, unlock: 'bronze', debris: '#c47a3a' },
  { nameKey: 'tier.reinforced', cost: 80, hp: 900, breakCost: 26, unlock: 'reinforced', debris: '#cfd8dc' }
]

/** Pieux. dps : dégâts/s aux ennemis dessus · wearPerSec : usure · slow : multiplicateur de vitesse (0,65 = −35 %). */
export const SPIKE_TIERS: readonly SpikeLevel[] = [
  { nameKey: 'tier.spikeWood', cost: 45, hp: 220, dps: 35, wearPerSec: 14, slow: 0.75, debris: '#b08a55' },
  { nameKey: 'tier.spikeStone', cost: 60, hp: 370, dps: 52, wearPerSec: 12, slow: 0.7, unlock: 'spikeStone', debris: '#a9afbd' },
  { nameKey: 'tier.spikeReinforced', cost: 90, hp: 530, dps: 76, wearPerSec: 9, slow: 0.6, unlock: 'spikeReinforced', debris: '#cfd8dc' }
]

// ───────────────────────────────────────────────────────────── 6. TOURELLES
//
//   niveaux 1 → 3   communs à toutes les tourelles
//   niveau 4        choix d'une branche : double canons ou canon lourd
//   niveaux 5 → 7   la branche évolue
//   niveaux 8 → 10  évolution (compétence à débloquer) : Minigun / Canon explosif
//
// cost : prix pour atteindre ce niveau depuis le précédent (niveau 1 : prix de pose).
// Stats : damage (par tir) · fireRate (tirs/s) · range (px) · hp · bulletSpeed (px/s) · splash (rayon d'explosion en px, optionnel).

export const TURRET_COSTS = {
  /** Prix de pose (niveau 1). */
  place: 120,
  /** Coût de franchissement pour les ennemis (ils cassent ce qui bloque). */
  breakCost: 12
}

/** Premier niveau d'évolution (Minigun / Canon explosif) : il demande une compétence de plus. */
export const TURRET_EVOLVE_AT = 8

/**
 * Armes posables par joueur, tourelles et Tesla confondues (ex. 6 tourelles + 4 Tesla) :
 * `base`, plus `perRank` par rang de l'amélioration « Tourelles » (arbre de compétences, voir PERK_BALANCE.turrets).
 */
export const TURRET_LIMIT = { base: 4, perRank: 1 }

/** Pieux posables par joueur : `base`, plus `perRank` par rang de l'amélioration « Pieux » (arbre de compétences). */
export const SPIKE_LIMIT = { base: 3, perRank: 1 }

/** Niveaux 1 à 3. */
export const TURRET_LEVELS_PLAIN: readonly TurretLevel[] = [
  { cost: TURRET_COSTS.place, stats: { damage: 15, fireRate: 2.2, range: 200, hp: 180, bulletSpeed: 560 } },
  { cost: 175, stats: { damage: 24, fireRate: 2.2, range: 200, hp: 250, bulletSpeed: 560 } },
  { cost: 250, stats: { damage: 38, fireRate: 2.4, range: 210, hp: 350, bulletSpeed: 560 } }
]

/** Branches : name / blurb / accent (texte et couleur) + `levels` = niveaux 4 à 10. */
export const TURRET_BRANCH_CONFIG: Record<1 | 2, TurretBranchDef> = {
  1: {
    nameKey: 'turret.branch.1.name',
    blurbKey: 'turret.branch.1.blurb',
    accent: '#4dd0e1',
    levels: [
      // Niveaux 4 à 7 : double canons
      { cost: 380, stats: { damage: 42, fireRate: 4.8, range: 220, hp: 410, bulletSpeed: 560 } },
      { cost: 500, stats: { damage: 50, fireRate: 5.4, range: 230, hp: 480, bulletSpeed: 580 } },
      { cost: 640, stats: { damage: 62, fireRate: 6.0, range: 240, hp: 560, bulletSpeed: 590 } },
      { cost: 800, stats: { damage: 78, fireRate: 7.0, range: 250, hp: 660, bulletSpeed: 600 } },
      // Niveaux 8 à 10 : Minigun
      { cost: 1100, stats: { damage: 85, fireRate: 12, range: 255, hp: 780, bulletSpeed: 640 } },
      { cost: 1600, stats: { damage: 98, fireRate: 14, range: 262, hp: 890, bulletSpeed: 650 } },
      { cost: 2000, stats: { damage: 112, fireRate: 16, range: 270, hp: 1020, bulletSpeed: 660 } }
    ]
  },
  2: {
    nameKey: 'turret.branch.2.name',
    blurbKey: 'turret.branch.2.blurb',
    accent: '#ff9800',
    levels: [
      // Niveaux 4 à 7 : canon lourd
      { cost: 420, stats: { damage: 92, fireRate: 2.4, range: 250, hp: 460, bulletSpeed: 640 } },
      { cost: 550, stats: { damage: 112, fireRate: 2.4, range: 262, hp: 540, bulletSpeed: 660 } },
      { cost: 700, stats: { damage: 136, fireRate: 2.5, range: 275, hp: 630, bulletSpeed: 680 } },
      { cost: 880, stats: { damage: 160, fireRate: 2.6, range: 290, hp: 760, bulletSpeed: 700 } },
      // Niveaux 8 à 10 : Canon explosif (l'obus explose à l'impact et touche tout autour)
      { cost: 1300, stats: { damage: 204, fireRate: 2.8, range: 295, hp: 880, bulletSpeed: 550, splash: 70 } },
      { cost: 1900, stats: { damage: 247, fireRate: 2.8, range: 300, hp: 1050, bulletSpeed: 600, splash: 82 } },
      { cost: 2500, stats: { damage: 292, fireRate: 3.5, range: 310, hp: 1250, bulletSpeed: 650, splash: 95 } }
    ]
  }
}

/** Explosion du Canon explosif : dégâts au bord de la zone, en fraction des dégâts au centre (0,5 = 50 %). */
export const EXPLOSION = { edgeDamage: 0.4 }

/** Minigun : écart aléatoire de chaque balle (radians). */
export const MINIGUN = { spread: 0.2 }

// ───────────────────────────────────────────────────────────── 6 bis. MINE D'OR ET TESLA

/** Nombre maximum de mines par joueur. Les Tesla, elles, comptent dans la limite des tourelles (TURRET_LIMIT). */
export const GOLDMINE_LIMIT = 2

/** Mine d'or : rapporte `income` or à son propriétaire à la fin de chaque vague. Le niveau 1 se paie à la pose. */
export const GOLDMINE_TIERS = [
  { nameKey: 'tier.goldmine1', cost: 400, hp: 160, breakCost: 6, income: 70, debris: '#8d6e63' },
  { nameKey: 'tier.goldmine2', cost: 600, hp: 240, breakCost: 9, income: 150, debris: '#a9afbd' },
  { nameKey: 'tier.goldmine3', cost: 800, hp: 340, breakCost: 12, income: 250, debris: '#ffd54a' }
] as const
/** Mode live (sans vagues) : secondes entre deux versements. */
export const GOLDMINE_LIVE_PERIOD = 30

/**
 * Tesla : un arc frappe un ennemi puis saute de proche en proche.
 * damage : dégâts sur le premier · fireRate : décharges par seconde · range : portée (px) ·
 * targets : ennemis touchés au maximum · jump : distance d'un saut (px) · falloff : dégâts conservés à chaque saut.
 */
export const TESLA_TIERS: readonly TeslaTier[] = [
  { nameKey: 'tier.tesla1', cost: 250, hp: 160, breakCost: 8, damage: 25, fireRate: 0.9, range: 160, targets: 3, jump: 80, falloff: 0.7, debris: '#78909c' },
  { nameKey: 'tier.tesla2', cost: 380, hp: 250, breakCost: 11, damage: 45, fireRate: 1.0, range: 175, targets: 4, jump: 90, falloff: 0.72, debris: '#90a4ae' },
  { nameKey: 'tier.tesla3', cost: 620, hp: 380, breakCost: 14, damage: 72, fireRate: 1.1, range: 190, targets: 5, jump: 100, falloff: 0.75, debris: '#b39ddb' }
]

/** Branches de la Tesla, niveaux 4 à 6 : 1 = arc en chaîne (foule), 2 = stase (paralyse), 3 = surcharge (une seule cible). */
export const TESLA_BRANCH_CONFIG: Record<1 | 2 | 3, TeslaBranchDef> = {
  1: {
    nameKey: 'unlock.teslaChain.name',
    blurbKey: 'tesla.branch.1.blurb',
    levelKey: 'level.teslaChain',
    accent: '#e040fb',
    levels: [
      { cost: 700, hp: 460, breakCost: 16, damage: 90, fireRate: 1.15, range: 200, targets: 6, jump: 110, falloff: 0.8, debris: '#b39ddb' },
      { cost: 950, hp: 560, breakCost: 18, damage: 110, fireRate: 1.2, range: 210, targets: 7, jump: 115, falloff: 0.84, debris: '#b39ddb' },
      { cost: 1300, hp: 680, breakCost: 20, damage: 135, fireRate: 1.25, range: 220, targets: 8, jump: 120, falloff: 0.88, debris: '#b39ddb' }
    ]
  },
  2: {
    nameKey: 'unlock.teslaStasis.name',
    blurbKey: 'tesla.branch.2.blurb',
    levelKey: 'level.teslaStasis',
    accent: '#64ffda',
    levels: [
      { cost: 700, hp: 480, breakCost: 16, damage: 60, fireRate: 1.1, range: 195, targets: 5, jump: 105, falloff: 0.75, stun: 0.5, debris: '#80cbc4' },
      { cost: 950, hp: 600, breakCost: 18, damage: 70, fireRate: 1.1, range: 205, targets: 5, jump: 110, falloff: 0.75, stun: 0.65, debris: '#80cbc4' },
      { cost: 1300, hp: 740, breakCost: 20, damage: 80, fireRate: 1.1, range: 215, targets: 6, jump: 115, falloff: 0.75, stun: 0.8, debris: '#80cbc4' }
    ]
  },
  3: {
    nameKey: 'unlock.teslaOverload.name',
    blurbKey: 'tesla.branch.3.blurb',
    levelKey: 'level.teslaOverload',
    accent: '#ff7043',
    levels: [
      { cost: 750, hp: 440, breakCost: 16, damage: 24, fireRate: 5, range: 200, targets: 1, jump: 0, falloff: 1, rampMax: 4, debris: '#ffab91' },
      { cost: 1000, hp: 540, breakCost: 18, damage: 32, fireRate: 5, range: 210, targets: 1, jump: 0, falloff: 1, rampMax: 4, debris: '#ffab91' },
      { cost: 1400, hp: 660, breakCost: 20, damage: 42, fireRate: 5, range: 220, targets: 1, jump: 0, falloff: 1, rampMax: 4, debris: '#ffab91' }
    ]
  }
}

/**
 * Stase : après une paralysie, un monstre ne peut plus être paralysé pendant `immunity` secondes (toutes Tesla confondues).
 * Les boss ne sont jamais paralysés, seulement ralentis de `bossSlow` (0,4 = -40 %) pendant la même durée.
 */
export const STASIS = { immunity: 1.5, bossSlow: 0.4 }

/** Surcharge : secondes sur la même cible pour atteindre le multiplicateur `rampMax` (à cadence normale). */
export const OVERLOAD = { rampSeconds: 3 }

// ───────────────────────────────────────────────────────────── 7. TECHNOLOGIES

/** Overclocking : multiplicateur de cadence de tir de TOUTES les tourelles, selon le rang (1 à 5). */
export const OVERCLOCK_LEVELS: readonly number[] = [1.2, 1.4, 1.6, 1.8, 2]

/** Toile de l'araignée : posée sur une arme de défense, elle réduit sa cadence de tir. */
export const WEB_CONFIG = {
  /** Portée de crachat (px). */
  range: 190,
  /** Secondes entre deux toiles. */
  cooldown: 4.5,
  /** Préparation avant le tir : l'araignée se dresse, le joueur peut réagir. */
  windup: 0.70,
  /** Vol de la toile (s). */
  flight: 0.4,
  /** Durée du ralentissement (s). */
  duration: 5,
  /** Multiplicateur de cadence sous la toile. */
  slow: 0.4
}

/**
 * Cracheur : s'arrête à portée d'une tourelle et la bombarde d'acide jusqu'à sa mort.
 * Le tir du joueur le vise en priorité dès qu'il est à portée (voir priorityEnemy dans update.ts).
 */
export const SPIT_CONFIG = {
  /** Portée de crachat (px). */
  range: 180,
  /** Secondes entre deux crachats. */
  cooldown: 2.5,
  /** Préparation avant le tir : le joueur voit la lueur verte et peut réagir. */
  windup: 0.6,
  /** Vol de l'acide (s). */
  flight: 0.5,
  /** Dégâts infligés à la tourelle touchée. */
  damage: 25
}

/** Sauteur : ignore les bâtiments dans son trajet et bondit par-dessus le premier obstacle solide (pas la forteresse). */
export const JUMP_CONFIG = {
  /** Durée du bond (s). */
  duration: 0.5,
  /** Hauteur maximale affichée (px), purement visuelle. */
  height: 25,
  /** Nombre de cases d'obstacles qu'il peut franchir d'un seul bond. */
  maxCells: 2
}

// ───────────────────────────────────────────────────────────── 7 bis. ÉVÉNEMENTS ALÉATOIRES

export type EventKind = 'fog' | 'bloodmoon' | 'storm' | 'blizzard' | 'goldrush'

/** Multiplicateurs appliqués pendant un événement (×1 par défaut). */
export interface EventMods {
  /** Monstres : vitesse, dégâts, nombre (hors boss), or rapporté. */
  mobSpeed: number
  mobDamage: number
  mobCount: number
  reward: number
  /** Vitesse de déplacement des joueurs. */
  playerSpeed: number
  /** Tourelles et Tesla : dégâts par tir, cadence de tir. `teslaDamage` s'ajoute à `turretDamage` pour les Tesla. */
  turretDamage: number
  teslaDamage: number
  fireRate: number
}

export interface EventDef {
  /** Clés de traduction (i18n) : nom et phrase affichée à l'arrivée de l'événement. */
  nameKey: string
  taglineKey: string
  /** Couleur de l'annonce. */
  accent: string
  /** Voile de couleur posé sur toute la scène pendant l'événement. */
  tint: string
  /** Seulement ce qui change par rapport à une vague normale. */
  mods: Partial<EventMods>
}

/**
 * Événements aléatoires : au début d'une vague (à partir de `from`), un événement peut survenir avec la probabilité `chance`.
 * Il dure toute la vague. `fadeSeconds` : durée de l'apparition / disparition des effets visuels.
 *
 * Brouillard : seuls les monstres éclairés (près d'un joueur, d'une tourelle ou de la forteresse) sont visibles (voir FOG).
 * Lune de sang : monstres plus rapides et plus violents, mais ils rapportent plus d'or.
 * Orage : la foudre tombe sur les monstres, parfois sur un bâtiment (voir STORM) ; les Tesla sont surchargées.
 * Blizzard : tout le monde est ralenti, les monstres surtout ; les armes tirent moins vite.
 * Ruée vers l'or : plus de monstres, et beaucoup plus d'or.
 */
export const EVENTS: { from: number; chance: number; fadeSeconds: number; bannerSeconds: number; list: Record<EventKind, EventDef> } = {
  from: 3,
  chance: 0.25,
  fadeSeconds: 2.5,
  bannerSeconds: 4.5,
  list: {
    fog: {
      nameKey: 'event.fog.name',
      taglineKey: 'event.fog.tagline',
      accent: '#b0bec5',
      tint: 'rgba(110, 140, 165, 0.14)',
      mods: { mobSpeed: 1.2, turretDamage: 1.25 }
    },
    bloodmoon: {
      nameKey: 'event.bloodmoon.name',
      taglineKey: 'event.bloodmoon.tagline',
      accent: '#ff5252',
      tint: 'rgba(150, 10, 20, 0.16)',
      mods: { mobSpeed: 1.1, mobDamage: 1.3, reward: 1.5 }
    },
    storm: {
      nameKey: 'event.storm.name',
      taglineKey: 'event.storm.tagline',
      accent: '#81d4fa',
      tint: 'rgba(15, 25, 60, 0.28)',
      mods: { teslaDamage: 1.5 }
    },
    blizzard: {
      nameKey: 'event.blizzard.name',
      taglineKey: 'event.blizzard.tagline',
      accent: '#e1f5fe',
      tint: 'rgba(200, 228, 255, 0.16)',
      mods: { mobSpeed: 0.7, playerSpeed: 0.85, fireRate: 0.8 }
    },
    goldrush: {
      nameKey: 'event.goldrush.name',
      taglineKey: 'event.goldrush.tagline',
      accent: '#ffd54a',
      tint: 'rgba(255, 190, 40, 0.09)',
      mods: { mobCount: 1.35, reward: 1.75 }
    }
  }
}

/** Brouillard : couleur de la brume (« r, g, b ») et rayons de visibilité (px) autour de chaque joueur, tourelle et de la forteresse. */
export const FOG = {
  rgb: '150, 168, 184',
  sight: { player: 200, turret: 100, base: 140 }
}

/** Orage : la foudre tombe à intervalle aléatoire (s), tant qu'il y a des monstres. */
export const STORM = {
  interval: [1.2, 2.6],
  /** Dégâts aux monstres dans le rayon (px) ; ils augmentent avec les vagues comme les PV d'un Rôdeur. */
  damage: 60,
  radius: 65,
  /** Probabilité de toucher un bâtiment au lieu d'un monstre, et part de ses PV max perdue. */
  buildingChance: 0.2,
  buildingDamage: 0.15
}

// ───────────────────────────────────────────────────────────── 8. COMPÉTENCES

/** Prix (en points de compétence) de chaque déblocage de l'arbre. */
export const UNLOCK_COST = {
  stone: 140,
  bronze: 280,
  reinforced: 450,
  spikeStone: 220,
  spikeReinforced: 450,
  double: 450,
  heavy: 500,
  minigun: 900,
  explosive: 1000,
  goldmine: 500,
  tesla: 800,
  teslaChain: 1350,
  teslaStasis: 1000,
  teslaOverload:1200
}

/**
 * Améliorations du joueur : costs = prix de chaque rang (la longueur = rang maximum) ·
 * perRank = bonus par rang en fraction de la valeur de base (0,1 = +10 %).
 * Précision : perRank = part d'anticipation par rang (0,2 × 5 rangs = 100 %). Overclocking : voir OVERCLOCK_LEVELS.
 */
export const PERK_BALANCE = {
  speed: { costs: [100, 180, 260, 340, 420], perRank: 0.1 },
  fireRate: { costs: [150, 280, 400, 580, 750], perRank: 0.25 },
  range: { costs: [120, 250, 360, 480, 600], perRank: 0.05 },
  damage: { costs: [180, 380, 660, 920, 1200], perRank: 0.4 },
  bulletSpeed: { costs: [110, 170, 310, 460, 600], perRank: 0.1 },
  overclock: { costs: [700, 1200, 1600, 2200, 3000], perRank: 0 },
  precision: { costs: [130, 300, 540, 770, 900], perRank: 0.2 },
 turrets: { costs: [350, 500, 850, 1300, 1800, 2400], perRank: 0 },
  // Capacité active « Balles enflammées » : le rang 1 la débloque, les suivants l'améliorent (voir ABILITY_CONFIG).
  fireBullets: { costs: [500, 800, 1250, 1600, 2000], perRank: 0 },
  // Nombre de pieux posables : 3 de base, +1 par rang (voir SPIKE_LIMIT).
  spikes: { costs: [250, 380, 540, 760, 990], perRank: 0 },
  // Capacités actives : le rang 1 débloque, les suivants améliorent (voir ABILITY_CONFIG).
  frostWave: { costs: [450, 700, 1100, 1500, 1900], perRank: 0 },
  repairKit: { costs: [450, 700, 1100, 1500, 1900], perRank: 0 },
  flare: { costs: [350, 550, 850, 1200, 1600], perRank: 0 }
}

/** Capacités actives : touches 1 à 3 du joueur, jusqu'à ABILITY_SLOTS équipées par partie. */
export const ABILITY_SLOTS = 3

/**
 * Balles enflammées : pendant `duration` secondes les balles du joueur enflamment les monstres touchés,
 * qui brûlent `burnSeconds` secondes (la brûlure se relance à chaque nouvelle balle, elle ne s'additionne pas).
 * Une ligne par rang (1 à 5) : duration = durée de l'effet (s) · cooldown = recharge depuis l'activation (s) · burnDps = dégâts de brûlure par seconde.
 */
export const ABILITY_CONFIG = {
  fireBullets: {
    burnSeconds: 3,
    /** Choc thermique : une balle enflammée sur un monstre gelé inflige d'un coup autant que `shockSeconds` de brûlure, et le dégèle. */
    shockSeconds: 3,
    ranks: [
      { duration: 10, cooldown: 60, burnDps: 20 },
      { duration: 11, cooldown: 57, burnDps: 26 },
      { duration: 12, cooldown: 53, burnDps: 34 },
      { duration: 13, cooldown: 48, burnDps: 44 },
      { duration: 15, cooldown: 42, burnDps: 60 }
    ]
  },
  /** Onde de givre : les monstres à moins de `radius` px sont ralentis (déplacement et attaque) de `slow` pendant `duration` s. */
  frostWave: {
    ranks: [
      { duration: 4, cooldown: 45, radius: 160, slow: 0.5 },
      { duration: 4.5, cooldown: 42, radius: 180, slow: 0.55 },
      { duration: 5, cooldown: 39, radius: 200, slow: 0.6 },
      { duration: 5.5, cooldown: 36, radius: 220, slow: 0.65 },
      { duration: 6, cooldown: 32, radius: 245, slow: 0.72 }
    ]
  },
  /** Kit de réparation : rend `heal` (part des PV max) aux bâtiments à moins de `radius` px et retire leurs toiles. Gratuit en or.
      `duration` : durée de l'effet visuel seulement. */
  repairKit: {
    ranks: [
      { duration: 1, cooldown: 70, radius: 140, heal: 0.4 },
      { duration: 1, cooldown: 65, radius: 160, heal: 0.55 },
      { duration: 1, cooldown: 60, radius: 180, heal: 0.7 },
      { duration: 1, cooldown: 55, radius: 200, heal: 0.85 },
      { duration: 1, cooldown: 50, radius: 225, heal: 1 }
    ]
  },
  /** Fusée éclairante : lancée `throwDistance` px devant le joueur, elle éclaire `radius` px pendant `duration` s (perce le
      brouillard) ; les monstres dans sa lumière subissent `vuln` de dégâts en plus (mettre 0 pour ne faire qu'éclairer). */
  flare: {
    throwDistance: 200,
    ranks: [
      { duration: 8, cooldown: 55, radius: 180, vuln: 0.1 },
      { duration: 10, cooldown: 51, radius: 210, vuln: 0.15 },
      { duration: 12, cooldown: 47, radius: 240, vuln: 0.2 },
      { duration: 14, cooldown: 43, radius: 275, vuln: 0.25 },
      { duration: 16, cooldown: 38, radius: 315, vuln: 0.3 }
    ]
  }
}

// ───────────────────────────────────────────────────────────── 9. POINTS DE FIN DE PARTIE

/**
 * Points = (Σ monstres tués × valeur + vagues × wavePoints) × (1 + vague × waveBonus).
 * `minion` : petits issus de la division d'un Éclateur.
 */
export const SCORE = {
  killPoints: { grunt: 1, runner: 1, brute: 3, splitter: 3, boss: 15, minion: 0.5, spider: 2, spitter: 3, jumper: 2, rageboss: 40 },
  /** Points par vague atteinte. */
  wavePoints: 10,
  /** Chaque vague atteinte augmente le total de 10 % : tenir longtemps est récompensé. */
  waveBonus: 0.1
}

// ───────────────────────────────────────────────────────────── 10. MODE DÉVELOPPEUR

/** Actif seulement avec `npm run dev` (touche F9, voir controls.ts). */
export const DEV_CONFIG = {
  /** Or gagné par seconde. */
  goldPerSecond: 200,
  /** Multiplicateur des récompenses de monstres. */
  rewardMult: 10
}

// ───────────────────────────────────────────────────────────── 11. BIOMES

/** Décor de fond propre à un biome (voir render.ts). */
export type BiomeDecor = 'meadow' | 'forest' | 'desert' | 'volcano' | 'void'

export interface BiomeDef {
  /** Clés de traduction (i18n) : nom et phrase affichée à l'arrivée dans le biome. */
  nameKey: string
  taglineKey: string
  /** Couleur de l'annonce. */
  accent: string
  /** Deux teintes du damier. */
  tileA: string
  tileB: string
  /** Grandes taches claires / sombres qui cassent le damier. */
  patchLight: string
  patchDark: string
  /** Petits traits et cailloux. */
  speckA: string
  speckB: string
  pebbleA: string
  pebbleB: string
  /** Couloirs d'apparition sur les bords. */
  edge: string
  /** Assombrissement des coins (0 à 1) : plus le biome est dur, plus la carte se referme. */
  vignette: number
  /** Voile de couleur posé sur toute la scène ('' = aucun). */
  tint: string
  decor: BiomeDecor
  /** Particules d'ambiance : count · speed (px/s, vers le haut si rise) · size (px) · drift (dérive latérale en px). */
  ambient: { color: string; count: number; speed: number; size: number; drift: number; rise: boolean }
}

/**
 * Le biome change toutes les `every` vagues (vagues 1 à 5 : le premier, 6 à 10 : le deuxième...).
 * Après le dernier, la carte reste dans le dernier biome. Passage d'un biome à l'autre : fondu de `fadeSeconds`.
 * Visuel seulement : la difficulté vient de WAVES ; le décor se durcit pour la montrer.
 */
export const BIOMES: { every: number; fadeSeconds: number; list: readonly BiomeDef[] } = {
  every: 5,
  fadeSeconds: 2.5,
  list: [
    {
      nameKey: 'biome.0.name',
      taglineKey: 'biome.0.tagline',
      accent: '#a5d6a7',
      tileA: '#1f3324',
      tileB: '#1c2f21',
      patchLight: 'rgba(60, 100, 60, 0.07)',
      patchDark: 'rgba(8, 20, 12, 0.1)',
      speckA: '#27412b',
      speckB: '#162419',
      pebbleA: 'rgba(160, 170, 160, 0.16)',
      pebbleB: 'rgba(110, 120, 110, 0.14)',
      edge: 'rgba(70, 40, 30, 0.45)',
      vignette: 0.45,
      tint: '',
      decor: 'meadow',
      ambient: { color: '#fff59d', count: 14, speed: 6, size: 1.4, drift: 10, rise: false }
    },
    {
      nameKey: 'biome.1.name',
      taglineKey: 'biome.1.tagline',
      accent: '#9ccc65',
      tileA: '#16261d',
      tileB: '#13211a',
      patchLight: 'rgba(40, 90, 70, 0.08)',
      patchDark: 'rgba(2, 10, 8, 0.18)',
      speckA: '#1d3a2c',
      speckB: '#0c1812',
      pebbleA: 'rgba(120, 150, 130, 0.14)',
      pebbleB: 'rgba(70, 100, 85, 0.14)',
      edge: 'rgba(40, 30, 35, 0.5)',
      vignette: 0.55,
      tint: 'rgba(10, 30, 40, 0.1)',
      decor: 'forest',
      ambient: { color: '#9ccc65', count: 22, speed: 10, size: 1.7, drift: 18, rise: true }
    },
    {
      nameKey: 'biome.2.name',
      taglineKey: 'biome.2.tagline',
      accent: '#ffcc80',
      tileA: '#4a3a22',
      tileB: '#43341f',
      patchLight: 'rgba(190, 150, 80, 0.09)',
      patchDark: 'rgba(30, 18, 6, 0.14)',
      speckA: '#5a4528',
      speckB: '#2e2214',
      pebbleA: 'rgba(215, 195, 155, 0.2)',
      pebbleB: 'rgba(150, 120, 80, 0.18)',
      edge: 'rgba(90, 40, 20, 0.5)',
      vignette: 0.6,
      tint: 'rgba(120, 70, 10, 0.08)',
      decor: 'desert',
      ambient: { color: '#d7b377', count: 28, speed: 4, size: 1.5, drift: 55, rise: false }
    },
    {
      nameKey: 'biome.3.name',
      taglineKey: 'biome.3.tagline',
      accent: '#ff8a65',
      tileA: '#2a2524',
      tileB: '#262120',
      patchLight: 'rgba(120, 100, 95, 0.07)',
      patchDark: 'rgba(0, 0, 0, 0.2)',
      speckA: '#3a3230',
      speckB: '#161212',
      pebbleA: 'rgba(160, 140, 130, 0.16)',
      pebbleB: 'rgba(90, 70, 65, 0.16)',
      edge: 'rgba(120, 30, 10, 0.55)',
      vignette: 0.68,
      tint: 'rgba(110, 20, 0, 0.12)',
      decor: 'volcano',
      ambient: { color: '#ff7043', count: 36, speed: 30, size: 1.8, drift: 14, rise: true }
    },
    {
      nameKey: 'biome.4.name',
      taglineKey: 'biome.4.tagline',
      accent: '#b388ff',
      tileA: '#1c1530',
      tileB: '#181229',
      patchLight: 'rgba(120, 80, 200, 0.08)',
      patchDark: 'rgba(0, 0, 10, 0.25)',
      speckA: '#2b2050',
      speckB: '#0e0a1c',
      pebbleA: 'rgba(170, 140, 230, 0.16)',
      pebbleB: 'rgba(100, 70, 160, 0.16)',
      edge: 'rgba(120, 30, 90, 0.55)',
      vignette: 0.78,
      tint: 'rgba(60, 0, 90, 0.14)',
      decor: 'void',
      ambient: { color: '#b388ff', count: 40, speed: 14, size: 1.9, drift: 22, rise: true }
    }
  ]
}

/**
 * Terrain généré à chaque partie (même graine chez l'hôte et l'invité). Les rochers bloquent tout le monde et ne se construisent pas ;
 * l'eau ralentit (joueurs et monstres) et ne se construit pas ; la boue ralentit un peu et se construit. Les monstres évitent l'eau et la boue
 * si un détour coûte moins cher.
 */
export const TERRAIN = {
  enabled: true,
  /** Nombre d'amas de chaque sorte : [minimum, maximum]. */
  rockClusters: [5, 8],
  waterPonds: [2, 4],
  mudPatches: [3, 5],
  /** Taille des amas (cases) : [minimum, maximum]. */
  rockSize: [2, 6],
  waterSize: [6, 14],
  mudSize: [5, 10],
  /** Cases libres gardées de chaque bord de la carte (couloirs d'apparition) et autour de la forteresse. */
  edgeMargin: 2,
  baseMargin: 2,
  /** Multiplicateur de vitesse sur l'eau et sur la boue. */
  waterSlow: 0.5,
  mudSlow: 0.72,
  /** Surcoût de chemin pour les monstres (les rochers sont infranchissables). */
  waterPathCost: 3,
  mudPathCost: 1
}
