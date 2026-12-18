/**
 * Types et fonctions des Tesla. Les chiffres (stats, prix) sont dans config.ts, section « Mine d'or et Tesla ».
 *
 *   niveaux 1 → 3   communs à toutes les Tesla (TESLA_TIERS)
 *   niveau 4        on choisit une branche (compétence à débloquer) : arc en chaîne, stase ou surcharge
 *   niveaux 5 et 6  la branche choisie continue d'évoluer
 */
import { TESLA_BRANCH_CONFIG, TESLA_TIERS } from './config'
import type { Branch } from './turrets'

export interface TeslaStats {
  cost: number
  hp: number
  breakCost: number
  /** Dégâts sur le premier ennemi, décharges par seconde, portée (px). */
  damage: number
  fireRate: number
  range: number
  /** Ennemis touchés au maximum, distance d'un saut (px), part des dégâts conservée à chaque saut. */
  targets: number
  jump: number
  falloff: number
  /** Couleur des éclats quand elle est touchée. */
  debris: string
  /** Stase : durée de la paralysie (s). */
  stun?: number
  /** Surcharge : multiplicateur de dégâts atteint après OVERLOAD.rampSeconds sur la même cible. */
  rampMax?: number
}

export type TeslaTier = TeslaStats & { nameKey: string }

export interface TeslaBranchDef {
  /** Clés de traduction (i18n) : nom, phrase de la carte de choix, nom du bâtiment avec son niveau. */
  nameKey: string
  blurbKey: string
  levelKey: string
  accent: string
  /** Niveaux 4 à 6. */
  levels: readonly TeslaStats[]
}

export type TeslaBranch = 1 | 2 | 3
export const TESLA_CHAIN = 1
export const TESLA_STASIS = 2
export const TESLA_OVERLOAD = 3

export const TESLA_BRANCHES: Record<TeslaBranch, TeslaBranchDef> = TESLA_BRANCH_CONFIG

/** Dernier niveau commun : l'amélioration suivante est le choix de la branche. */
export const TESLA_PLAIN_MAX = TESLA_TIERS.length
export const TESLA_SPEC_LEVEL = TESLA_PLAIN_MAX + 1
export const TESLA_MAX_LEVEL = TESLA_PLAIN_MAX + TESLA_BRANCHES[1].levels.length

const path = (b: TeslaBranch): TeslaTier[] => [...TESLA_TIERS, ...TESLA_BRANCHES[b].levels.map((l) => ({ ...l, nameKey: TESLA_BRANCHES[b].levelKey }))]

/** Tous les niveaux d'une Tesla, du premier au dernier, selon sa branche (0 = pas encore choisie). */
export const TESLA_PATHS: Record<Branch, readonly TeslaTier[]> = { 0: TESLA_TIERS, 1: path(1), 2: path(2), 3: path(3) }
