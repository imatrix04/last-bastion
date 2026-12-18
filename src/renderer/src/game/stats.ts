import { BARRICADE_TIERS, BUILDS, OVERCLOCK_LEVELS, PLAYER, SPIKE_LEVELS, WEB, type BuildKind, type SpikeLevel, type TierUnlock } from './config/constants'
import { PERKS, PERK_INDEX, hasUnlock, perkMult, type UnlockId } from './config/progress'
import { GOLDMINE_TIERS } from './config/config'
import { TESLA_BRANCHES, TESLA_MAX_LEVEL, TESLA_PATHS, TESLA_PLAIN_MAX, type TeslaTier } from './config/teslas'
import {
  TURRET_BRANCHES,
  TURRET_EVOLVE_LEVEL,
  TURRET_MAX_LEVEL,
  TURRET_PLAIN_MAX,
  TURRET_SPEC_LEVEL,
  isTurretBranch,
  turretInvested,
  turretLevel,
  turretForm,
  turretNextCost,
  type Branch,
  type TurretStats
} from './config/turrets'
import { spec, t, tr } from '../i18n'
import type { Building } from './types'

/** Ce qui définit le niveau d'un bâtiment (partagé entre la simulation, l'invité et l'interface). */
export type Leveled = Pick<Building, 'kind' | 'level' | 'branch'>

// ------------------------------------------------------------ murs et pieux : niveaux

/** Un niveau de mur ou de pieux. */
export interface Tier {
  /** Clé de traduction (i18n). */
  nameKey: string
  /** Prix pour atteindre ce niveau depuis le précédent (niveau 1 : prix de pose). */
  cost: number
  hp: number
  breakCost: number
  /** Compétence qui débloque ce niveau. */
  unlock?: TierUnlock
  /** Couleur des éclats quand il est touché. */
  debris: string
}

const WALL_TIERS: readonly Tier[] = [
  { nameKey: BUILDS.barricade.nameKey, cost: BUILDS.barricade.cost, hp: BUILDS.barricade.hp, breakCost: BUILDS.barricade.breakCost, debris: '#9c6a35' },
  ...BARRICADE_TIERS
]
const SPIKE_TIERS: readonly Tier[] = SPIKE_LEVELS.map((l) => ({ nameKey: l.nameKey, cost: l.cost, hp: l.hp, breakCost: 0, unlock: l.unlock, debris: l.debris }))

/**
 * Niveaux d'un mur, de pieux, d'une mine ou d'une Tesla (null pour une tourelle, qui a sa propre configuration : turrets.ts).
 * `branch` ne compte que pour une Tesla : sans branche, on ne voit que ses niveaux communs.
 */
export function tiersOf(kind: BuildKind, branch: Branch = 0): readonly Tier[] | null {
  return kind === 'barricade' ? WALL_TIERS : kind === 'spikes' ? SPIKE_TIERS : kind === 'goldmine' ? GOLDMINE_TIERS : kind === 'tesla' ? TESLA_PATHS[branch] : null
}

export const maxLevelOf = (kind: BuildKind): number => (kind === 'tesla' ? TESLA_MAX_LEVEL : (tiersOf(kind)?.length ?? TURRET_MAX_LEVEL))

export function tierOf(kind: BuildKind, level: number, branch: Branch = 0): Tier | null {
  const t = tiersOf(kind, branch)
  return t ? t[Math.min(t.length, Math.max(1, level)) - 1] : null
}

export const spikeStats = (level: number): SpikeLevel => SPIKE_LEVELS[Math.min(SPIKE_LEVELS.length, Math.max(1, level)) - 1]

const clampLevel = <T>(tiers: readonly T[], level: number): T => tiers[Math.min(tiers.length, Math.max(1, level)) - 1]
export const goldmineStats = (level: number): (typeof GOLDMINE_TIERS)[number] => clampLevel(GOLDMINE_TIERS, level)
export const teslaStats = (level: number, branch: Branch): TeslaTier => clampLevel(TESLA_PATHS[branch], level)

// ------------------------------------------------------------------------ tourelles

export { TURRET_SPEC_LEVEL }

export const turretStats = (level: number, branch: Branch): TurretStats => turretLevel(level, branch).stats

/** Armes de défense : ce que l'Overclocking accélère et que les araignées prennent pour cible. */
export const isWeapon = (kind: BuildKind): boolean => kind === 'turret' || kind === 'tesla'

/** Multiplicateur de l'Overclocking pour un rang donné (0 = pas d'Overclocking). */
export const overclockMult = (rank: number): number => (rank > 0 ? OVERCLOCK_LEVELS[Math.min(OVERCLOCK_LEVELS.length, rank) - 1] : 1)

/** Multiplicateur de cadence de tir d'une arme : Overclocking du joueur qui l'a construite, toile d'araignée. */
export function fireRateMult(b: Pick<Building, 'boost' | 'web'>): number {
  return overclockMult(b.boost) * (b.web > 0 ? WEB.slow : 1)
}

// ------------------------------------------------------------------ points de vie, prix

export function maxHpOf(kind: BuildKind, level: number, branch: Branch): number {
  if (kind === 'turret') return turretStats(level, branch).hp
  return tierOf(kind, level, branch)?.hp ?? BUILDS[kind].hp
}

export function breakCostOf(b: Leveled): number {
  return tierOf(b.kind, b.level, b.branch)?.breakCost ?? BUILDS[b.kind].breakCost
}

/** Or dépensé pour obtenir ce bâtiment (pose + améliorations) : sert au remboursement et au prix des réparations. */
export function investedCost(b: Leveled): number {
  if (b.kind === 'turret') return turretInvested(b.level, b.branch)
  const tiers = tiersOf(b.kind, b.branch)
  if (!tiers) return BUILDS[b.kind].cost
  let total = 0
  for (let l = 1; l <= Math.min(b.level, tiers.length); l++) total += tiers[l - 1].cost
  return total
}

export interface UpgradeStep {
  /** `direct` : amélioration immédiate · `choice` : l'interface propose le choix de branche. */
  mode: 'direct' | 'choice'
  /** Prix (pour un choix : celui de la branche débloquée la moins chère). */
  cost: number
  label: string
  /** Compétence manquante : l'amélioration existe mais n'est pas débloquée. */
  locked: boolean
}

/** Prochaine amélioration, ou null au niveau maximum. `unlocks` : compétences du joueur qui améliore. */
export function nextUpgrade(b: Leveled, unlocks: number): UpgradeStep | null {
  if (awaitsBranch(b)) {
    const all = branchesOf(b.kind)
    const open = all.filter((branch) => branchUnlocked(unlocks, b.kind, branch))
    const cost = Math.min(...(open.length > 0 ? open : all).map((branch) => branchCost(b.kind, branch)))
    return { mode: 'choice', cost, label: t('level.choose', { n: b.level + 1 }), locked: open.length === 0 }
  }
  if (b.kind === 'turret') {
    const cost = turretNextCost(b.level, b.branch)
    if (cost === null) return null
    if (b.level + 1 === TURRET_EVOLVE_LEVEL) {
      const need = b.branch === 1 ? 'minigun' : 'explosive'
      return { mode: 'direct', cost, label: t('level.evolve', { n: b.level + 1, name: t(b.branch === 1 ? 'unlock.minigun.name' : 'unlock.explosive.name') }), locked: !hasUnlock(unlocks, need) }
    }
    return { mode: 'direct', cost, label: t('level.n', { 0: b.level + 1 }), locked: false }
  }
  const tiers = tiersOf(b.kind, b.branch)
  const next = tiers && b.level < tiers.length ? tiers[b.level] : null
  if (!next) return null
  return { mode: 'direct', cost: next.cost, label: b.branch !== 0 ? t('level.n', { 0: b.level + 1 }) : t(next.nameKey), locked: next.unlock !== undefined && !hasUnlock(unlocks, next.unlock) }
}

// --------------------------------------------------- branches (tourelles et Tesla)

/** Compétence qui débloque chaque branche, dans l'ordre des branches (1, 2, 3). */
const BRANCH_UNLOCKS: Partial<Record<BuildKind, readonly UnlockId[]>> = {
  turret: ['double', 'heavy'],
  tesla: ['teslaChain', 'teslaStasis', 'teslaOverload']
}

type Specialized = Exclude<Branch, 0>

const branchesOf = (kind: BuildKind): Specialized[] => (BRANCH_UNLOCKS[kind] ?? []).map((_, i) => (i + 1) as Specialized)

/** Le bâtiment est au dernier niveau commun : sa prochaine amélioration est le choix d'une branche. */
export const awaitsBranch = (b: Pick<Building, 'kind' | 'level'>): boolean =>
  (b.kind === 'turret' && b.level === TURRET_PLAIN_MAX) || (b.kind === 'tesla' && b.level === TESLA_PLAIN_MAX)

/** Faux aussi si cette branche n'existe pas pour ce bâtiment. */
export function branchUnlocked(unlocks: number, kind: BuildKind, branch: Branch): boolean {
  const id = branch === 0 ? undefined : BRANCH_UNLOCKS[kind]?.[branch - 1]
  return id !== undefined && hasUnlock(unlocks, id)
}

/** Prix en or du premier niveau d'une branche. */
export const branchCost = (kind: BuildKind, branch: Specialized): number =>
  kind === 'tesla' ? TESLA_BRANCHES[branch].levels[0].cost : isTurretBranch(branch) ? TURRET_BRANCHES[branch].levels[0].cost : Infinity

/** Nom d'un bâtiment à son niveau, sous forme de texte « à traduire » (voir `spec` : il peut voyager vers l'autre joueur). */
export const levelSpec = (b: Leveled): string => {
  if (b.kind === 'turret') {
    const form = turretForm(b.level, b.branch)
    const key = form === 'minigun' ? 'level.minigun' : form === 'explosive' ? 'level.explosive' : b.branch !== 0 ? `level.branch${b.branch}` : 'level.plain'
    return spec(key, b.level)
  }
  // Le niveau ne sert qu'aux noms qui l'affichent (branches de la Tesla).
  return spec(tierOf(b.kind, b.level, b.branch)?.nameKey ?? BUILDS[b.kind].nameKey, b.level)
}

export const levelName = (b: Leveled): string => tr(levelSpec(b))

// ------------------------------------------------------------------------- joueur

export interface PlayerStats {
  speed: number
  fireRate: number
  damage: number
  range: number
  bulletSpeed: number
  /** Part de l'anticipation du mouvement des ennemis (0 = vise leur position actuelle, 1 = interception complète). */
  lead: number
}

/** Statistiques du joueur : valeurs de base (PLAYER) × bonus de ses améliorations. */
export function playerStats(perks: readonly number[]): PlayerStats {
  return {
    lead: Math.min(1, (perks[PERK_INDEX.precision] ?? 0) * PERKS[PERK_INDEX.precision].perRank),
    speed: PLAYER.speed * perkMult(perks, 'speed'),
    fireRate: PLAYER.fireRate * perkMult(perks, 'fireRate'),
    damage: PLAYER.damage * perkMult(perks, 'damage'),
    range: PLAYER.range * perkMult(perks, 'range'),
    bulletSpeed: PLAYER.bulletSpeed * perkMult(perks, 'bulletSpeed')
  }
}
