import {
  BUILD_ORDER,
  BUILDS,
  COLS,
  ROWS,
  TILE,
  type BuildKind
} from './config/constants'
import { GAME } from './config/config'
import { GOLDMINE_LIMIT } from './config/config'
import { floating } from '../i18n'
import { addText, burst, ring, smoke, sparks, repaired, upgraded, wallBuilt, turretBuilt, spikesBuilt } from './fx'
import { buildingAt, distToRect, idx, isBaseCell } from './grid'
import { PERK_INDEX, buildUnlocked, spikeCap, turretCap } from './config/progress'
import { awaitsBranch, branchCost, branchUnlocked, investedCost, levelSpec, maxHpOf, nextUpgrade } from './stats'
import type { Branch } from './config/turrets'
import { TESLA_OVERLOAD } from './config/teslas'
import { T_ROCK, T_WATER, terrainAt } from './terrain'
import { STAT } from './runstats'
import type { Building, GameState, Player } from './types'

export type PlacementStatus = 'ok' | 'repair' | 'upgrade' | 'poor' | 'invalid' | 'occupied' | 'limit' | 'locked'

/** Distance maximale (en cases) entre un joueur et la tourelle qu'il spécialise à distance. */
const PICK_REACH = Math.max(GAME.pickReach, GAME.mouseReach)

/** Case ciblée : celle visée à la souris si elle est active, sinon celle juste devant le joueur. */
export function buildTarget(p: Player): { col: number; row: number } {
  if (p.cursor) return p.cursor
  return { col: Math.floor(p.x / TILE) + p.dirX, row: Math.floor(p.y / TILE) + p.dirY }
}

/** Case visée à la souris trop loin du joueur (la case devant lui est toujours à portée). */
export function tooFar(p: Player, col: number, row: number): boolean {
  if (!p.cursor || p.cursor.col !== col || p.cursor.row !== row) return false
  return Math.hypot(p.x - (col + 0.5) * TILE, p.y - (row + 0.5) * TILE) > GAME.mouseReach * TILE
}

function farWarning(state: GameState, col: number, row: number): void {
  addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 20, floating('float.invalid'), '#ff8a65')
}

/** On laisse libres le bord de la carte (couloirs d'apparition) et la forteresse. */
export function isBuildable(col: number, row: number): boolean {
  return col >= 1 && row >= 1 && col <= COLS - 2 && row <= ROWS - 2 && !isBaseCell(col, row)
}

/** Tourelles et Tesla partagent la même limite : elles se comptent ensemble. */
const isWeaponKind = (kind: BuildKind): boolean => kind === 'turret' || kind === 'tesla'

function owned(state: GameState, kind: BuildKind, owner: number): number {
  const weapon = isWeaponKind(kind)
  return state.grid.reduce((n, b) => (b && b.owner === owner && (b.kind === kind || (weapon && isWeaponKind(b.kind))) ? n + 1 : n), 0)
}

/** Pieux encore debout posés par ce joueur. */
export const spikesOwned = (state: GameState, owner: number): number => owned(state, 'spikes', owner)

/** Armes (tourelles et Tesla) encore debout posées par ce joueur. */
export const turretsOwned = (state: GameState, owner: number): number => owned(state, 'turret', owner)

/** Nombre maximum de bâtiments de ce type par joueur (les murs sont illimités). */
export function buildCap(kind: BuildKind, perks: readonly number[]): number {
  switch (kind) {
    case 'turret':
    case 'tesla':
      return turretCap(perks)
    case 'spikes':
      return spikeCap(perks)
    case 'goldmine':
      return GOLDMINE_LIMIT
    default:
      return Infinity
  }
}

const LIMIT_KEYS: Partial<Record<BuildKind, string>> = {
  turret: 'float.limitTurrets',
  spikes: 'float.limitSpikes',
  goldmine: 'float.limitMines',
  tesla: 'float.limitTurrets'
}

export function placementStatus(state: GameState, p: Player, col: number, row: number): PlacementStatus {
  if (!isBuildable(col, row) || tooFar(p, col, row)) return 'invalid'
  // Ni rocher ni eau : on ne construit pas dessus (la boue, si)
  const ground = terrainAt(state, col, row)
  if (ground === T_ROCK || ground === T_WATER) return 'invalid'
  const existing = buildingAt(state, col, row)
  if (existing) {
    if (existing.hp < existing.maxHp) return 'repair'
    // On n'améliore que ce qu'on a construit soi-même.
    if (existing.owner !== p.id) return 'occupied'
    const up = nextUpgrade(existing, p.unlocks)
    return up && !up.locked ? 'upgrade' : 'occupied'
  }
  const kind = BUILD_ORDER[p.selected]
  if (!buildUnlocked(p.unlocks, kind)) return 'locked'
  for (const q of state.players) {
    if (Math.floor(q.x / TILE) === col && Math.floor(q.y / TILE) === row) return 'invalid'
  }
  // Un mur ou une tourelle ne se pose pas sur un monstre : il resterait coincé dedans et ne pourrait plus attaquer.
  if (BUILDS[BUILD_ORDER[p.selected]].solid && enemyOnTile(state, col, row)) return 'invalid'
  if (owned(state, kind, p.id) >= buildCap(kind, p.perks)) return 'limit'
  return p.gold >= BUILDS[BUILD_ORDER[p.selected]].cost ? 'ok' : 'poor'
}

/** Un monstre vivant touche-t-il cette case ? */
function enemyOnTile(state: GameState, col: number, row: number): boolean {
  for (const e of state.enemies) {
    if (e.hp > 0 && distToRect(e.x, e.y, col * TILE, row * TILE, TILE, TILE) < e.radius) return true
  }
  return false
}

/** Pose un bâtiment sans contrôle ni paiement (utilisé par la construction et les tests). */
/** `boost` : rang d'Overclocking du joueur qui construit (0 = aucun). */
export function placeBuilding(state: GameState, kind: BuildKind, col: number, row: number, boost = 0, owner = 0): Building {
  const def = BUILDS[kind]
  const b: Building = {
    kind,
    col,
    row,
    hp: def.hp,
    maxHp: def.hp,
    cooldown: 0,
    angle: 0,
    level: 1,
    branch: 0,
    pop: 0,
    recoil: 0,
    side: 1,
    boost,
    web: 0,
    repairCd: 0,
    owner,
    targeting: 0
  }
  state.grid[idx(col, row)] = b
  if (def.solid) state.flowDirty = true
  return b
}

/**
 * Passe un bâtiment au niveau supérieur sans contrôle ni paiement.
 * `branch` ne sert que pour le passage à la spécialisation (niveau 4) d'une tourelle ou d'une Tesla.
 */
export function upgradeBuilding(state: GameState, b: Building, branch: Branch = 0): void {
  const ratio = b.maxHp > 0 ? b.hp / b.maxHp : 1
  if (awaitsBranch(b)) {
    if (branch === 0) return
    b.branch = branch
    // La Surcharge choisit toujours le plus costaud : le mode de ciblage ne la concerne plus.
    if (b.kind === 'tesla' && branch === TESLA_OVERLOAD) b.targeting = 0
  }
  b.level += 1
  b.maxHp = maxHpOf(b.kind, b.level, b.branch)
  b.hp = Math.max(1, Math.round(b.maxHp * ratio))
  b.pop = 1
  // Le coût de franchissement d'une barricade change : les ennemis doivent recalculer leur trajet.
  if (BUILDS[b.kind].solid) state.flowDirty = true
}

function upgradeFx(state: GameState, b: Building): void {
  const cx = (b.col + 0.5) * TILE
  const cy = (b.row + 0.5) * TILE
  upgraded(state, cx, cy)
  ring(state, cx, cy, '#ffd54a', 44)
  sparks(state, cx, cy, '#ffe082', 14, 190)
  smoke(state, cx, cy + 6, '#d7ccc8', 3, 45)
  const label = b.kind === 'turret' && b.branch === 0 ? floating('level.n', b.level) : '@' + levelSpec(b)
  addText(state, cx, cy - 40, label, '#ffe082')
}

/** Prix d'une réparation (partielle) : un quart de l'or investi, au prorata des PV rendus. */
function repairAmount(b: Building): { amount: number; cost: number } {
  // Chaque réparation rend une part des PV max (50 % par défaut), puis la case est en recharge.
  const amount = Math.min(b.maxHp - b.hp, Math.ceil(b.maxHp * GAME.repair.fraction))
  // Une réparation complète coûte environ un quart de l'or investi dans le bâtiment.
  return { amount, cost: Math.ceil((investedCost(b) * 0.25 * amount) / b.maxHp) }
}

/** Répare un bâtiment et fait payer `p`. Faux si l'or manque. `quiet` : pas de son (réparation en masse, un seul son pour le lot). */
function repairBuilding(state: GameState, p: Player, b: Building, quiet: boolean): boolean {
  const { amount, cost } = repairAmount(b)
  if (p.gold < cost) return false
  const cx = (b.col + 0.5) * TILE
  const cy = (b.row + 0.5) * TILE
  p.gold -= cost
  state.stats[STAT.goldSpent] += cost
  state.stats[STAT.repairs]++
  b.hp += amount
  b.repairCd = GAME.repair.cooldown
  if (!quiet) repaired(state, cx, cy)
  addText(state, cx, cy - 20, `+${Math.round((amount / b.maxHp) * 100)} % PV`, '#90caf9')
  sparks(state, cx, cy, '#80d8ff', 4, 90)
  burst(state, cx, cy, '#80d8ff', 2, 40, 3)
  return true
}

/**
 * Répare d'un coup les bâtiments abîmés autour du joueur (rayon `GAME.repairAllReach` cases), les plus touchés d'abord,
 * jusqu'à épuisement de son or. Les bâtiments en recharge sont ignorés.
 */
export function actRepairAll(state: GameState, p: Player): boolean {
  const reach = GAME.repairAllReach * TILE
  const hurt: Building[] = []
  for (const b of state.grid) {
    if (!b || b.hp >= b.maxHp || b.repairCd > 0) continue
    if (Math.hypot(p.x - (b.col + 0.5) * TILE, p.y - (b.row + 0.5) * TILE) <= reach) hurt.push(b)
  }
  if (hurt.length === 0) {
    addText(state, p.x, p.y - 24, floating('float.nothingToRepair'), '#b0bec5')
    return false
  }
  hurt.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)
  let done = 0
  for (const b of hurt) {
    if (!repairBuilding(state, p, b, done > 0)) continue
    done++
  }
  if (done === 0) {
    addText(state, p.x, p.y - 24, floating('float.noGold'), '#ff8a65')
    return false
  }
  return true
}

/** Construit sur la case ciblée, ou répare le bâtiment qui s'y trouve. `press` = front montant de la touche. */
export function actPlace(state: GameState, p: Player, press: boolean): boolean {
  const { col, row } = buildTarget(p)
  const cx = (col + 0.5) * TILE
  const cy = (row + 0.5) * TILE
  switch (placementStatus(state, p, col, row)) {
    case 'ok': {
      const kind = BUILD_ORDER[p.selected]
      p.gold -= BUILDS[kind].cost
      state.stats[STAT.goldSpent] += BUILDS[kind].cost
      state.stats[STAT.built]++
      const b = placeBuilding(state, kind, col, row, p.perks[PERK_INDEX.overclock] ?? 0, p.id)
      b.pop = 0.7
      if (kind === 'barricade' || kind === 'goldmine') wallBuilt(state, cx, cy)
      else if (kind === 'turret' || kind === 'tesla') turretBuilt(state, cx, cy)
      else spikesBuilt(state, cx, cy)
      burst(state, cx, cy, '#d7ccc8', 6, 70)
      smoke(state, cx, cy + 8, '#a1887f', 3, 40)
      return true
    }
    case 'repair': {
      const b = buildingAt(state, col, row)
      if (!b) return false
      if (b.repairCd > 0) {
        if (press) addText(state, cx, cy - 20, floating('float.repairIn', Math.ceil(b.repairCd)), '#90caf9')
        return false
      }
      if (!repairBuilding(state, p, b, false)) {
        if (press) addText(state, p.x, p.y - 24, floating('float.noGold'), '#ff8a65')
        return false
      }
      return true
    }
    case 'poor':
      if (press) addText(state, p.x, p.y - 24, floating('float.noGold'), '#ff8a65')
      return false
    case 'limit':
      if (press) {
        const kind = BUILD_ORDER[p.selected]
        const key = LIMIT_KEYS[kind]
        if (key) addText(state, p.x, p.y - 24, floating(key, buildCap(kind, p.perks)), '#ff8a65')
      }
      return false
    case 'locked':
      if (press) addText(state, p.x, p.y - 24, floating('float.locked'), '#ce93d8')
      return false
    case 'invalid':
      if (press) addText(state, p.x, p.y - 24, floating('float.invalid'), '#ff8a65')
      return false
    default:
      return false
  }
}

/**
 * Améliore le bâtiment ciblé. Pour une tourelle ou une Tesla de niveau 3 rien n'est dépensé : on demande à l'interface
 * de proposer le choix de branche (`state.choice`), puis `applyBranch` conclut.
 */
export function actUpgrade(state: GameState, p: Player): boolean {
  const { col, row } = buildTarget(p)
  if (tooFar(p, col, row)) {
    farWarning(state, col, row)
    return false
  }
  const b = buildingAt(state, col, row)
  if (!b) {
    addText(state, p.x, p.y - 24, floating('float.nothingToUpgrade'), '#b0bec5')
    return false
  }
  if (b.owner !== p.id) {
    addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 20, floating('float.owner', b.owner + 1), '#b0bec5')
    return false
  }
  const next = nextUpgrade(b, p.unlocks)
  if (!next) {
    addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 20, floating('float.maxLevel'), '#b0bec5')
    return false
  }
  if (next.locked) {
    addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 20, floating('float.locked'), '#ce93d8')
    return false
  }
  if (p.gold < next.cost) {
    addText(state, p.x, p.y - 24, floating('float.noGold'), '#ff8a65')
    return false
  }
  if (next.mode === 'choice') {
    state.choice = { kind: b.kind === 'tesla' ? 'tesla' : 'turret', player: p.id, col, row }
    return true
  }
  p.gold -= next.cost
  state.stats[STAT.goldSpent] += next.cost
  upgradeBuilding(state, b)
  upgradeFx(state, b)
  return true
}

/**
 * Passe une tourelle ou une Tesla de niveau 3 au niveau 4 avec la branche choisie. `player` : celui qui demande ;
 * il doit avoir débloqué la branche et être à portée du bâtiment.
 */
export function applyBranch(state: GameState, col: number, row: number, branch: Branch, player: Player): boolean {
  if (branch === 0) return false
  const b = buildingAt(state, col, row)
  if (!b || !awaitsBranch(b) || b.owner !== player.id) return false
  if (!branchUnlocked(player.unlocks, b.kind, branch)) return false
  if (Math.hypot(player.x - (col + 0.5) * TILE, player.y - (row + 0.5) * TILE) > PICK_REACH * TILE) return false
  const cost = branchCost(b.kind, branch)
  if (player.gold < cost) {
    addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 20, floating('float.noGold'), '#ff8a65')
    return false
  }
  player.gold -= cost
  state.stats[STAT.goldSpent] += cost
  upgradeBuilding(state, b, branch)
  upgradeFx(state, b)
  state.shake = Math.min(1, state.shake + 0.08)
  return true
}

/** Bascule la tourelle ciblée entre « ennemi le plus proche d'elle » et « ennemi le plus proche de la forteresse ». */
export function actToggleTarget(state: GameState, p: Player): boolean {
  const { col, row } = buildTarget(p)
  if (tooFar(p, col, row)) {
    farWarning(state, col, row)
    return false
  }
  const b = buildingAt(state, col, row)
  if (!b || (b.kind !== 'turret' && b.kind !== 'tesla' && b.kind !== 'barricade')) {
    addText(state, p.x, p.y - 24, floating('float.aimTurret'), '#b0bec5')
    return false
  }
  if (b.owner !== p.id) {
    addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 20, floating('float.owner', b.owner + 1), '#b0bec5')
    return false
  }
  if (b.kind === 'tesla' && b.branch === TESLA_OVERLOAD) {
    addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 28, floating('float.targetStrongest'), '#ffab91')
    return false
  }
  if (b.kind === 'barricade') {
    // Mur <-> porte : seul l'aspect et le passage des joueurs changent, les monstres la traitent toujours comme un mur.
    b.targeting = b.targeting === 0 ? 1 : 0
    addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 28, floating(b.targeting === 1 ? 'float.doorOn' : 'float.doorOff'), '#ffcc80')
    ring(state, (col + 0.5) * TILE, (row + 0.5) * TILE, '#ffcc80', 30)
    return true
  }
  b.targeting = b.targeting === 0 ? 1 : 0
  addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 28, floating(b.targeting === 1 ? 'float.targetFortress' : 'float.targetTurret'), '#80deea')
  ring(state, (col + 0.5) * TILE, (row + 0.5) * TILE, '#80deea', 30)
  return true
}

/** Démolit le bâtiment ciblé (le sien) et rembourse une partie de l'or investi selon son état. */
export function actRemove(state: GameState, p: Player): boolean {
  const { col, row } = buildTarget(p)
  if (tooFar(p, col, row)) {
    farWarning(state, col, row)
    return false
  }
  const b = buildingAt(state, col, row)
  if (!b) return false
  if (b.owner !== p.id) {
    addText(state, (col + 0.5) * TILE, (row + 0.5) * TILE - 20, floating('float.owner', b.owner + 1), '#b0bec5')
    return false
  }
  const refund = Math.round(investedCost(b) * 0.5 * (b.hp / b.maxHp))
  p.gold += refund
  state.grid[idx(col, row)] = null
  if (BUILDS[b.kind].solid) state.flowDirty = true
  const cx = (col + 0.5) * TILE
  const cy = (row + 0.5) * TILE
  burst(state, cx, cy, '#bcaaa4', 8, 90)
  smoke(state, cx, cy, '#8d6e63', 3, 50)
  if (refund > 0) addText(state, cx, cy, `+${refund}`, '#ffd54a')
  return true
}
