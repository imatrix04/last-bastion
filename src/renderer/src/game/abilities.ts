import { ABILITY_CONFIG } from './config/config'
import { COLS, ROWS, TILE } from './config/constants'
import { abilityRank, type AbilityId } from './config/progress'
import { floating, t } from '../i18n'
import { addText, burst, repaired, ring, sparks } from './fx'
import type { AbilityHud, GameState, Player } from './types'

/** Valeurs d'une capacité active pour un rang donné (0 = sans objet pour cette capacité). */
export interface AbilityStats {
  /** Secondes d'effet. */
  duration: number
  /** Recharge, comptée depuis l'activation (s). */
  cooldown: number
  /** Balles enflammées : dégâts de brûlure par seconde, et secondes de brûlure après une balle. */
  burnDps: number
  burnSeconds: number
  /** Portée de l'effet (px). */
  radius: number
  /** Onde de givre : ralentissement (0,5 = moitié moins vite). */
  slow: number
  /** Kit de réparation : part des PV max rendus. */
  heal: number
  /** Fusée éclairante : dégâts subis en plus dans la lumière. */
  vuln: number
}

/** Rang 0 traité comme 1 : la capacité doit être débloquée avant. */
export function abilityStats(id: AbilityId, perks: readonly number[]): AbilityStats {
  return statsAtRank(id, abilityRank(perks, id))
}

function statsAtRank(id: AbilityId, rank: number): AbilityStats {
  const ranks = ABILITY_CONFIG[id].ranks
  const none = { burnDps: 0, radius: 0, slow: 0, heal: 0, vuln: 0 }
  return { ...none, burnSeconds: ABILITY_CONFIG.fireBullets.burnSeconds, ...ranks[Math.min(ranks.length, Math.max(1, rank)) - 1] }
}

/** Ce que fait la capacité à un rang donné, en une ligne (compétences et Arsenal). */
export function abilityLine(id: AbilityId, rank: number): string {
  const a = statsAtRank(id, rank)
  const d = a.duration
  const c = a.cooldown
  if (id === 'frostWave') return t('ability.lineFrost', { d, c, s: Math.round(a.slow * 100), r: Math.round((a.radius / TILE) * 10) / 10 })
  if (id === 'repairKit') return t('ability.lineRepair', { c, h: Math.round(a.heal * 100), r: Math.round((a.radius / TILE) * 10) / 10 })
  if (id === 'flare') return t('ability.lineFlare', { d, c, v: Math.round(a.vuln * 100), r: Math.round((a.radius / TILE) * 10) / 10 })
  return t('ability.line', { d, c, b: a.burnDps })
}

/** Dégâts de brûlure par seconde des balles du joueur à cet instant (0 = pas de capacité enflammée active). */
export function activeBurn(p: Player): number {
  for (let i = 0; i < p.abilities.length; i++) {
    if (p.abilities[i] === 'fireBullets' && p.abilityOn[i] > 0) return abilityStats('fireBullets', p.perks).burnDps
  }
  return 0
}

/** Écoule les durées et recharges d'un joueur. */
export function tickAbilities(p: Player, dt: number): void {
  for (let i = 0; i < p.abilityOn.length; i++) {
    p.abilityOn[i] = Math.max(0, p.abilityOn[i] - dt)
    p.abilityCd[i] = Math.max(0, p.abilityCd[i] - dt)
  }
}

/** Fait brûler les fusées (hôte / local). */
export function tickFlares(state: GameState, dt: number): void {
  let w = 0
  for (const f of state.flares) {
    f.t -= dt
    if (f.t > 0) state.flares[w++] = f
  }
  state.flares.length = w
}

function frostWave(state: GameState, p: Player, s: AbilityStats): void {
  for (const e of state.enemies) {
    if (e.hp <= 0 || Math.hypot(e.x - p.x, e.y - p.y) > s.radius + e.radius) continue
    e.chillT = s.duration
    e.chillSlow = s.slow
    burst(state, e.x, e.y, '#b3e5fc', 4, 70)
  }
  ring(state, p.x, p.y, '#e1f5fe', s.radius * 0.6)
  ring(state, p.x, p.y, '#4fc3f7', s.radius)
  sparks(state, p.x, p.y, '#e1f5fe', 24, 320)
}

/** Faux s'il n'y a rien à réparer à portée : la capacité n'est alors pas consommée. */
function repairKit(state: GameState, p: Player, s: AbilityStats): boolean {
  let done = 0
  for (const b of state.grid) {
    if (!b || (b.hp >= b.maxHp && b.web <= 0)) continue
    const x = (b.col + 0.5) * TILE
    const y = (b.row + 0.5) * TILE
    if (Math.hypot(x - p.x, y - p.y) > s.radius) continue
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * s.heal)
    b.web = 0
    ring(state, x, y, '#69f0ae', 26)
    sparks(state, x, y, '#b9f6ca', 6, 110)
    done++
  }
  if (done === 0) return false
  ring(state, p.x, p.y, '#69f0ae', s.radius)
  repaired(state, p.x, p.y)
  return true
}

function throwFlare(state: GameState, p: Player, s: AbilityStats): void {
  const len = Math.hypot(p.dirX, p.dirY) || 1
  const reach = ABILITY_CONFIG.flare.throwDistance
  const x = Math.max(TILE / 2, Math.min(COLS * TILE - TILE / 2, p.x + (p.dirX / len) * reach))
  const y = Math.max(TILE / 2, Math.min(ROWS * TILE - TILE / 2, p.y + (p.dirY / len) * reach))
  state.flares.push({ x, y, t: s.duration, dur: s.duration, r: s.radius, vuln: s.vuln })
  burst(state, x, y, '#ff8a80', 14, 150)
  sparks(state, x, y, '#fff59d', 16, 260)
  ring(state, x, y, '#ff8a80', 70)
}

const FLOATS = {
  fireBullets: ['float.fireBullets', '#ffab40'],
  frostWave: ['float.frostWave', '#81d4fa'],
  repairKit: ['float.repairKit', '#69f0ae'],
  flare: ['float.flare', '#ff8a80']
} as const

/** Déclenche la capacité de l'emplacement `slot` si elle est équipée et rechargée. */
export function activateAbility(state: GameState, p: Player, slot: number): boolean {
  const id = p.abilities[slot]
  if (!id || p.abilityCd[slot] > 0 || p.abilityOn[slot] > 0) return false
  const s = abilityStats(id, p.perks)
  if (id === 'frostWave') frostWave(state, p, s)
  else if (id === 'flare') throwFlare(state, p, s)
  else if (id === 'repairKit') {
    if (!repairKit(state, p, s)) {
      addText(state, p.x, p.y - 28, floating('float.nothingToRepair'), '#b0bec5')
      return false
    }
  } else {
    ring(state, p.x, p.y, '#ff7043', 60)
    sparks(state, p.x, p.y, '#ffab40', 14, 220)
    burst(state, p.x, p.y, '#ff5722', 8, 120)
  }
  p.abilityOn[slot] = s.duration
  p.abilityCd[slot] = s.cooldown
  addText(state, p.x, p.y - 28, floating(FLOATS[id][0]), FLOATS[id][1])
  return true
}

/** Barre de capacités d'un joueur pour l'interface. */
export function abilityHud(p: Player): AbilityHud[] {
  return p.abilities.map((id, i) => {
    const s = abilityStats(id, p.perks)
    return { id, on: p.abilityOn[i] ?? 0, onMax: s.duration, cd: p.abilityCd[i] ?? 0, cdMax: s.cooldown }
  })
}
