import type { GameState } from './types'

/** Statistiques d'une partie : un tableau de nombres (même ordre chez l'hôte et chez l'invité, qui le reçoit tel quel). */
export const STAT = {
  /** Dégâts infligés : tir du joueur, tourelles, Tesla, pieux, feu (brûlure et choc thermique). */
  dmgPlayer: 0,
  dmgTurret: 1,
  dmgTesla: 2,
  dmgSpikes: 3,
  dmgFire: 4,
  /** Bâtiments posés / détruits par les monstres. */
  built: 5,
  lost: 6,
  /** Or gagné (monstres, vagues, mines) et or dépensé (construction, améliorations, réparations). */
  goldEarned: 7,
  goldSpent: 8,
  /** Dégâts reçus par la forteresse. */
  baseDamage: 9,
  /** Réparations faites. */
  repairs: 10,
  /** Vagues enchaînées avant la fin de la précédente. */
  chained: 11,
  /** Durée de la vague la plus longue (s) et durée de la partie (s). */
  longestWave: 12,
  time: 13
} as const

export const STAT_COUNT = 14

export const newStats = (): number[] => new Array(STAT_COUNT).fill(0)

export function addStat(state: GameState, stat: number, amount: number): void {
  state.stats[stat] += amount
}
