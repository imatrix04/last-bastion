import { BASE, COLS, ROWS, TILE } from './config/constants'
import { TERRAIN } from './config/config'
import type { GameState } from './types'

/** Contenu d'une case du terrain (`state.terrain`). */
export const T_NONE = 0
export const T_ROCK = 1
export const T_WATER = 2
export const T_MUD = 3

/** Générateur pseudo-aléatoire à graine (mulberry32) : l'hôte et l'invité tirent le même terrain. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const newSeed = (): number => Math.floor(Math.random() * 2147483647) + 1

/** Nombre entier entre `lo` et `hi` inclus. */
const between = (r: () => number, range: readonly number[]): number => range[0] + Math.floor(r() * (range[1] - range[0] + 1))

/** Zone interdite au terrain : bordure de la carte et abords de la forteresse. */
function reserved(col: number, row: number): boolean {
  const m = TERRAIN.edgeMargin
  if (col < m || row < m || col >= COLS - m || row >= ROWS - m) return true
  const b = TERRAIN.baseMargin
  return col >= BASE.col - b && col < BASE.col + BASE.cols + b && row >= BASE.row - b && row < BASE.row + BASE.rows + b
}

/** Fait pousser un amas de `size` cases à partir d'une case de départ, par marche aléatoire. */
function grow(cells: Uint8Array, r: () => number, kind: number, size: number): void {
  let col = Math.floor(r() * COLS)
  let row = Math.floor(r() * ROWS)
  for (let placed = 0, tries = 0; placed < size && tries < size * 8; tries++) {
    if (!reserved(col, row) && cells[row * COLS + col] === T_NONE) {
      cells[row * COLS + col] = kind
      placed++
    }
    const d = Math.floor(r() * 4)
    col = Math.max(0, Math.min(COLS - 1, col + (d === 0 ? 1 : d === 1 ? -1 : 0)))
    row = Math.max(0, Math.min(ROWS - 1, row + (d === 2 ? 1 : d === 3 ? -1 : 0)))
  }
}

/** Terrain de la partie `seed` : tableau de COLS × ROWS cases, sans aucune poche coupée de la forteresse. */
export function generateTerrain(seed: number): Uint8Array {
  const cells = new Uint8Array(COLS * ROWS)
  if (!TERRAIN.enabled) return cells
  const r = rng(seed)
  // Les mares et la boue d'abord : les rochers se posent ensuite par-dessus sans les écraser.
  for (let i = between(r, TERRAIN.waterPonds); i > 0; i--) grow(cells, r, T_WATER, between(r, TERRAIN.waterSize))
  for (let i = between(r, TERRAIN.mudPatches); i > 0; i--) grow(cells, r, T_MUD, between(r, TERRAIN.mudSize))
  for (let i = between(r, TERRAIN.rockClusters); i > 0; i--) grow(cells, r, T_ROCK, between(r, TERRAIN.rockSize))

  // Rien ne doit être coupé de la forteresse : tout ce qui n'est pas joignable sans traverser un rocher devient rocher.
  const reach = new Uint8Array(COLS * ROWS)
  const queue: number[] = []
  for (let row = BASE.row; row < BASE.row + BASE.rows; row++) {
    for (let col = BASE.col; col < BASE.col + BASE.cols; col++) {
      reach[row * COLS + col] = 1
      queue.push(row * COLS + col)
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]
    const col = i % COLS
    const row = Math.floor(i / COLS)
    for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nc = col + dc
      const nr = row + dr
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
      const j = nr * COLS + nc
      if (reach[j] || cells[j] === T_ROCK) continue
      reach[j] = 1
      queue.push(j)
    }
  }
  for (let i = 0; i < cells.length; i++) if (!reach[i] && cells[i] !== T_ROCK) cells[i] = T_ROCK
  return cells
}

/** Installe le terrain de la graine `seed` (les chemins des monstres sont recalculés). */
export function applyTerrain(state: GameState, seed: number): void {
  state.mapSeed = seed
  state.terrain = generateTerrain(seed)
  state.flowDirty = true
}

export function terrainAt(state: GameState, col: number, row: number): number {
  return col < 0 || row < 0 || col >= COLS || row >= ROWS ? T_NONE : state.terrain[row * COLS + col]
}

/** Multiplicateur de vitesse à cet endroit (eau, boue). */
export function terrainSpeed(state: GameState, x: number, y: number): number {
  const t = terrainAt(state, Math.floor(x / TILE), Math.floor(y / TILE))
  return t === T_WATER ? TERRAIN.waterSlow : t === T_MUD ? TERRAIN.mudSlow : 1
}
