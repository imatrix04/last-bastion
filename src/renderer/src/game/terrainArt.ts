import { COLS, HEIGHT, ROWS, TILE, WIDTH } from './config/constants'
import { GFX } from './config/graphics'
import { T_MUD, T_ROCK, T_WATER } from './terrain'
import type { GameState } from './types'

/**
 * Dessin du terrain. Les cases voisines d'une même sorte fusionnent en une seule forme (comme les murs) : le contour de l'amas est
 * suivi d'une case à l'autre puis adouci, et les détails passent d'une case à l'autre sans couture.
 * Tout ce qui ne bouge pas est peint une fois dans un calque ; seuls l'eau et les bulles de boue sont redessinées à chaque image.
 */

type Pt = [number, number]

/** Valeur pseudo-aléatoire stable pour une case (ou un sommet de la grille). */
function cellHash(col: number, row: number, k: number): number {
  let h = (Math.imul(col + 1, 73856093) ^ Math.imul(row + 1, 19349663) ^ Math.imul(k + 1, 83492791)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const kindAt = (t: Uint8Array, c: number, r: number): number => (c < 0 || r < 0 || c >= COLS || r >= ROWS ? 0 : t[r * COLS + c])

/** Cases d'une sorte donnée, en [colonne, rangée]. */
function cellsOf(t: Uint8Array, kind: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < t.length; i++) if (t[i] === kind) out.push([i % COLS, Math.floor(i / COLS)])
  return out
}

/** Contours des amas (sens horaire) : trois points par côté libre, rentrés de `inset` à `inset + wobble` px vers l'intérieur. */
function contours(t: Uint8Array, kind: number, inset: number, wobble: number): Pt[][] {
  // Côtés libres, rangés par sommet de départ. Directions : 0 droite, 1 bas, 2 gauche, 3 haut (l'amas est toujours à droite du trait).
  const DIRS: Pt[] = [[1, 0], [0, 1], [-1, 0], [0, -1]]
  const key = (x: number, y: number, d: number): number => (y * (COLS + 1) + x) * 4 + d
  const edges = new Set<number>()
  for (const [c, r] of cellsOf(t, kind)) {
    if (kindAt(t, c, r - 1) !== kind) edges.add(key(c, r, 0))
    if (kindAt(t, c + 1, r) !== kind) edges.add(key(c + 1, r, 1))
    if (kindAt(t, c, r + 1) !== kind) edges.add(key(c + 1, r + 1, 2))
    if (kindAt(t, c - 1, r) !== kind) edges.add(key(c, r + 1, 3))
  }
  const loops: Pt[][] = []
  while (edges.size > 0) {
    const first: number = edges.values().next().value as number
    let d = first % 4
    let x = Math.floor(first / 4) % (COLS + 1)
    let y = Math.floor(Math.floor(first / 4) / (COLS + 1))
    const loop: Pt[] = []
    while (edges.delete(key(x, y, d))) {
      const [dx, dy] = DIRS[d]
      for (let k = 0; k < 3; k++) {
        const along = (0.25 + k * 0.25) * TILE
        const off = inset + cellHash(x, y, d * 3 + k + 40) * wobble
        loop.push([x * TILE + dx * along - dy * off, y * TILE + dy * along + dx * off])
      }
      x += dx
      y += dy
      // À droite d'abord : deux cases qui ne se touchent que par un coin restent séparées.
      for (const turn of [1, 0, 3]) {
        if (edges.has(key(x, y, (d + turn) % 4))) {
          d = (d + turn) % 4
          break
        }
      }
    }
    loops.push(loop)
  }
  return loops
}

/** Contour souple (courbes) ou anguleux (segments). */
function toPath(loops: Pt[][], smooth: boolean): Path2D {
  const p = new Path2D()
  for (const l of loops) {
    const n = l.length
    if (smooth) {
      p.moveTo((l[n - 1][0] + l[0][0]) / 2, (l[n - 1][1] + l[0][1]) / 2)
      for (let i = 0; i < n; i++) {
        const b = l[(i + 1) % n]
        p.quadraticCurveTo(l[i][0], l[i][1], (l[i][0] + b[0]) / 2, (l[i][1] + b[1]) / 2)
      }
    } else {
      l.forEach(([x, y], i) => (i === 0 ? p.moveTo(x, y) : p.lineTo(x, y)))
    }
    p.closePath()
  }
  return p
}

function strokePath(g: CanvasRenderingContext2D, p: Path2D, color: string, width: number): void {
  g.strokeStyle = color
  g.lineWidth = width
  g.stroke(p)
}

function ellipse(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, rot = 0): void {
  g.fillStyle = color
  g.beginPath()
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2)
  g.fill()
}

// ------------------------------------------------------------------ boue

function paintMud(g: CanvasRenderingContext2D, t: Uint8Array, shape: Path2D): void {
  const cells = cellsOf(t, T_MUD)
  // Terre humide qui déborde un peu sur le sol
  strokePath(g, shape, 'rgba(44, 29, 17, 0.28)', 7)
  strokePath(g, shape, 'rgba(44, 29, 17, 0.4)', 3.5)
  g.save()
  g.clip(shape)
  g.fillStyle = '#4b3522'
  g.fillRect(0, 0, WIDTH, HEIGHT)
  // Nappes de teintes différentes, plus larges qu'une case : aucune couture visible
  for (const [c, r] of cells) {
    const x = (c + cellHash(c, r, 1)) * TILE
    const y = (r + cellHash(c, r, 2)) * TILE
    const rad = 24 + cellHash(c, r, 3) * 16
    const rgb = cellHash(c, r, 4) < 0.5 ? '104, 78, 52' : '40, 25, 14'
    const blot = g.createRadialGradient(x, y, 0, x, y, rad)
    blot.addColorStop(0, `rgba(${rgb}, 0.5)`)
    blot.addColorStop(1, `rgba(${rgb}, 0)`)
    g.fillStyle = blot
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2)
  }
  // Mottes molles : bosses arrondies, éclairées en haut à gauche
  for (const [c, r] of cells) {
    for (let k = 0; k < 4; k++) {
      const x = (c + ((k % 2) + cellHash(c, r, 10 + k)) * 0.5) * TILE
      const y = (r + ((k >> 1) + cellHash(c, r, 14 + k)) * 0.5) * TILE
      const s = 3.5 + cellHash(c, r, 18 + k) * 4.5
      const rot = (cellHash(c, r, 22 + k) - 0.5) * 1.2
      ellipse(g, x + 1, y + 1.6, s * 1.1, s * 0.75, 'rgba(28, 18, 10, 0.4)', rot)
      ellipse(g, x, y, s, s * 0.66, '#5d442c', rot)
      ellipse(g, x - s * 0.2, y - s * 0.2, s * 0.6, s * 0.32, 'rgba(146, 114, 80, 0.38)', rot)
    }
  }
  // Flaques d'eau trouble : plusieurs ronds fondus en une forme irrégulière, qui peut passer d'une case à l'autre
  const puddles: Array<[number, number, number, number]> = []
  for (const [c, r] of cells) {
    if (cellHash(c, r, 26) > 0.55) continue
    const x = (c + 0.3 + cellHash(c, r, 27) * 0.4) * TILE
    const y = (r + 0.3 + cellHash(c, r, 28) * 0.4) * TILE
    const s = 7 + cellHash(c, r, 29) * 4
    puddles.push([x, y, s, s * 0.6])
    for (let k = 0; k < 3; k++) {
      const a = cellHash(c, r, 60 + k) * Math.PI * 2
      const q = s * (0.45 + cellHash(c, r, 63 + k) * 0.3)
      puddles.push([x + Math.cos(a) * s * 0.95, y + Math.sin(a) * s * 0.6, q, q * 0.65])
    }
  }
  for (const [grow, dy, color] of [
    [1.8, 1.2, '#86674a'],
    [1.4, 0, '#2c1e13'],
    [0, 0.6, '#33271c'],
    [-2.2, 1.4, '#40372b']
  ] as const) for (const [x, y, rx, ry] of puddles) if (rx + grow > 1 && ry + grow > 1) ellipse(g, x, y + dy, rx + grow, ry + grow, color)
  // Un reflet de ciel par flaque (le premier rond de chaque groupe de quatre)
  for (let i = 0; i < puddles.length; i += 4) {
    const [x, y, rx, ry] = puddles[i]
    ellipse(g, x - rx * 0.25, y - ry * 0.25, rx * 0.42, ry * 0.16, 'rgba(205, 214, 210, 0.5)', -0.15)
  }
  // Petits cailloux pris dans la boue
  for (const [c, r] of cells) {
    for (let k = 0; k < 2; k++) {
      if (cellHash(c, r, 30 + k) > 0.45) continue
      const x = (c + cellHash(c, r, 32 + k)) * TILE
      const y = (r + cellHash(c, r, 34 + k)) * TILE
      const s = 1.4 + cellHash(c, r, 36 + k) * 1.4
      ellipse(g, x + 0.6, y + 1, s + 0.6, s * 0.8 + 0.4, 'rgba(20, 12, 6, 0.55)')
      ellipse(g, x, y, s, s * 0.8, '#8a7660')
      ellipse(g, x - s * 0.3, y - s * 0.3, s * 0.4, s * 0.3, 'rgba(255, 240, 215, 0.5)')
    }
  }
  // Bord en creux : ombre sous la rive du haut, liseré clair sur celle du bas
  strokePath(g, shape, 'rgba(24, 14, 7, 0.3)', 12)
  strokePath(g, shape, 'rgba(24, 14, 7, 0.45)', 5)
  g.translate(0, -1.5)
  strokePath(g, shape, 'rgba(178, 132, 86, 0.35)', 1.4)
  g.restore()
}

// ------------------------------------------------------------------- eau

function paintWater(g: CanvasRenderingContext2D, t: Uint8Array, shape: Path2D): void {
  // Berge : terre mouillée puis sable
  strokePath(g, shape, 'rgba(20, 22, 16, 0.3)', 11)
  strokePath(g, shape, '#6d5c3e', 7)
  strokePath(g, shape, '#a08a5d', 3.5)
  g.save()
  g.clip(shape)
  g.fillStyle = '#0f3a57'
  g.fillRect(0, 0, WIDTH, HEIGHT)
  // De plus en plus clair en approchant du bord : la profondeur se lit sur toute la mare
  for (const [color, width] of [
    ['rgba(24, 92, 126, 0.45)', 46],
    ['rgba(30, 108, 142, 0.5)', 34],
    ['rgba(42, 130, 160, 0.5)', 22],
    ['rgba(74, 164, 182, 0.5)', 12],
    ['rgba(140, 208, 208, 0.45)', 5]
  ] as const) strokePath(g, shape, color, width)
  // Ombre de la berge du haut
  g.translate(0, 2)
  strokePath(g, shape, 'rgba(6, 26, 40, 0.3)', 3)
  g.translate(0, -2)
  g.restore()

  for (const [c, r] of cellsOf(t, T_WATER)) {
    const inner = kindAt(t, c, r - 1) === T_WATER && kindAt(t, c, r + 1) === T_WATER
    // Nénuphars
    if (cellHash(c, r, 50) < (inner ? 0.4 : 0.22)) {
      const n = cellHash(c, r, 51) < 0.5 ? 1 : 2
      for (let k = 0; k < n; k++) {
        const x = (c + 0.35 + k * 0.28) * TILE
        const y = (r + 0.4 + cellHash(c, r, 52 + k) * 0.25) * TILE
        const s = 5.2 - k * 1.5
        const a = cellHash(c, r, 54 + k) * Math.PI * 2
        ellipse(g, x + 1, y + 2, s, s * 0.8, 'rgba(4, 20, 32, 0.45)')
        g.fillStyle = k ? '#5f9c4c' : '#48833f'
        g.beginPath()
        g.moveTo(x, y)
        g.ellipse(x, y, s, s * 0.82, 0, a, a + Math.PI * 1.75)
        g.closePath()
        g.fill()
        g.strokeStyle = 'rgba(190, 226, 140, 0.45)'
        g.lineWidth = 0.7
        g.stroke()
        if (k === 0 && cellHash(c, r, 56) < 0.4) {
          for (let p = 0; p < 5; p++) ellipse(g, x + Math.cos(p * 1.257) * 1.7, y - 1 + Math.sin(p * 1.257) * 1.4, 1.5, 1.1, '#f3c6dc', p * 1.257)
          ellipse(g, x, y - 1, 1, 0.9, '#ffe082')
        }
      }
    }
    // Roseaux, sur certaines rives du haut
    if (kindAt(t, c, r - 1) === 0 && cellHash(c, r, 60) < 0.4) {
      const bx = (c + 0.3 + cellHash(c, r, 61) * 0.4) * TILE
      const by = r * TILE + 7
      for (let k = 0; k < 5; k++) {
        const x = bx + (k - 2) * 2.6
        const h = 9 + cellHash(c, r, 62 + k) * 6
        const lean = (k - 2) * 1.1
        g.strokeStyle = k % 2 ? '#5d8a3d' : '#3f6a31'
        g.lineWidth = 1.4
        g.beginPath()
        g.moveTo(x, by)
        g.quadraticCurveTo(x, by - h * 0.6, x + lean, by - h)
        g.stroke()
        if (k % 2) ellipse(g, x + lean, by - h, 1.2, 2.6, '#6b4423')
      }
    }
  }
}

/** Partie mobile de l'eau : vaguelettes, scintillements et écume qui respire le long des rives. */
function animateWater(ctx: CanvasRenderingContext2D, cells: Pt[], shape: Path2D, time: number): void {
  if (cells.length === 0) return
  ctx.save()
  ctx.clip(shape)
  ctx.lineCap = 'round'
  ctx.strokeStyle = 'rgba(190, 234, 246, 0.3)'
  ctx.lineWidth = 1.3
  ctx.beginPath()
  for (const [c, r] of cells) {
    for (let k = 0; k < 2; k++) {
      const x = c * TILE + cellHash(c, r, 70 + k) * 26 + Math.sin(time * 0.5 + r + k * 2) * 5
      const y = r * TILE + 9 + k * 19 + cellHash(c, r, 72 + k) * 6 + Math.sin(time * 1.4 + c * 0.9 + r * 0.5 + k * 2) * 1.6
      const w = 6 + cellHash(c, r, 74 + k) * 6
      ctx.moveTo(x - w, y)
      ctx.quadraticCurveTo(x - w / 2, y - 3, x, y)
      ctx.quadraticCurveTo(x + w / 2, y + 3, x + w, y)
    }
  }
  ctx.stroke()
  strokePath(ctx, shape, `rgba(226, 248, 250, ${0.3 + 0.14 * Math.sin(time * 1.3)})`, 3 + Math.sin(time * 1.3))
  if (GFX.ambient) {
    for (const [c, r] of cells) {
      const a = Math.sin(time * 1.1 + cellHash(c, r, 80) * 40)
      if (a < 0.6) continue
      const x = (c + 0.15 + cellHash(c, r, 81) * 0.7) * TILE
      const y = (r + 0.15 + cellHash(c, r, 82) * 0.7) * TILE
      const s = (a - 0.6) * 8
      ctx.fillStyle = `rgba(240, 252, 255, ${(a - 0.6) * 2})`
      ctx.fillRect(x - s, y - 0.5, s * 2, 1)
      ctx.fillRect(x - 0.5, y - s, 1, s * 2)
    }
  }
  ctx.restore()
}

/** Bulles qui gonflent puis éclatent à la surface de la boue. */
function animateMud(ctx: CanvasRenderingContext2D, cells: Pt[], time: number): void {
  for (const [c, r] of cells) {
    const h = cellHash(c, r, 90)
    if (h > 0.45) continue
    const cycle = time / (3.5 + h * 6) + h * 17
    const u = (cycle % 1) * 4
    if (u > 1) continue
    const n = Math.floor(cycle)
    const x = (c + 0.25 + cellHash(c, r, 91 + (n % 7)) * 0.5) * TILE
    const y = (r + 0.25 + cellHash(c, r, 101 + (n % 7)) * 0.5) * TILE
    if (u < 0.75) {
      const s = 1 + (u / 0.75) * 2.6
      ellipse(ctx, x, y, s + 0.8, s * 0.85 + 0.8, 'rgba(26, 15, 8, 0.6)')
      ellipse(ctx, x, y, s, s * 0.85, '#75522f')
      ellipse(ctx, x - s * 0.35, y - s * 0.35, s * 0.3, s * 0.25, 'rgba(255, 236, 205, 0.7)')
    } else {
      const k = (u - 0.75) / 0.25
      ctx.strokeStyle = `rgba(176, 132, 88, ${0.6 * (1 - k)})`
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.ellipse(x, y, 3.6 + k * 4, 3 + k * 3, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
}

// --------------------------------------------------------------- rochers

/** Épaisseur visible des rochers (px) : le dessus est décalé vers le haut, le flanc apparaît en bas. */
const ROCK_H = 6

/** Un amas de rochers est un seul relief : un maillage à facettes dont les cases voisines partagent les sommets et les hauteurs. */
function paintRocks(g: CanvasRenderingContext2D, t: Uint8Array): void {
  const cells = cellsOf(t, T_ROCK)
  if (cells.length === 0) return
  const shape = toPath(contours(t, T_ROCK, 1.5, 5), false)
  const solid = (c: number, r: number): boolean => kindAt(t, c, r) === T_ROCK

  // Ombre portée, puis flanc (empilé du bas vers le haut)
  g.save()
  g.translate(3, 5)
  g.fillStyle = 'rgba(0, 0, 0, 0.2)'
  g.fill(shape)
  strokePath(g, shape, 'rgba(0, 0, 0, 0.14)', 5)
  g.restore()
  g.save()
  g.lineJoin = 'round'
  g.translate(0, 2)
  strokePath(g, shape, '#1d2125', 2.4)
  for (let h = 0; h < ROCK_H; h++) {
    g.fillStyle = h < 2 ? '#2b3035' : '#3a4046'
    g.fill(shape)
    g.translate(0, -1)
  }
  strokePath(g, shape, '#1d2125', 2)
  g.clip(shape)
  g.fillStyle = '#6a7176'
  g.fillRect(-TILE, -TILE, WIDTH + TILE * 2, HEIGHT + TILE * 2)

  // Sommets du maillage : [x, y, hauteur]. Un sommet au bord de l'amas est bas, un sommet intérieur est haut.
  type V = [number, number, number]
  const jit = (x: number, y: number, k: number, amp: number): number => (cellHash(x, y, k) - 0.5) * amp
  const corner = (c: number, r: number): V => {
    const full = solid(c, r) && solid(c - 1, r) && solid(c, r - 1) && solid(c - 1, r - 1)
    return [c * TILE + jit(c, r, 110, full ? 14 : 0), r * TILE + jit(c, r, 111, full ? 14 : 0), full ? 10 + cellHash(c, r, 112) * 8 : 0]
  }
  /** Milieu du côté haut (`k` = 0) ou gauche (`k` = 1) de la case. */
  const mid = (c: number, r: number, k: 0 | 1): V => {
    const joined = solid(c, r) && (k === 0 ? solid(c, r - 1) : solid(c - 1, r))
    const x = (c + (k === 0 ? 0.5 : 0)) * TILE
    const y = (r + (k === 0 ? 0 : 0.5)) * TILE
    return [x + jit(c, r, 113 + k, joined ? 14 : 8), y + jit(c, r, 115 + k, joined ? 14 : 0), joined ? 9 + cellHash(c, r, 117 + k) * 10 : 0]
  }
  for (const [c, r] of cells) {
    const top: V = [(c + 0.5) * TILE + jit(c, r, 120, 14), (r + 0.5) * TILE + jit(c, r, 121, 12), 14 + cellHash(c, r, 122) * 7]
    const ring = [corner(c, r), mid(c, r, 0), corner(c + 1, r), mid(c + 1, r, 1), corner(c + 1, r + 1), mid(c, r + 1, 0), corner(c, r + 1), mid(c, r, 1)]
    for (let i = 0; i < 8; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % 8]
      // Éclairage de la facette : lumière venant du haut à gauche
      const ux = a[0] - top[0], uy = a[1] - top[1], uz = a[2] - top[2]
      const vx = b[0] - top[0], vy = b[1] - top[1], vz = b[2] - top[2]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const lit = (nx * -0.5 + ny * -0.65 + nz * 0.57) / (Math.hypot(nx, ny, nz) || 1)
      const l = Math.max(0, Math.min(1, lit)) * 0.85 + cellHash(c * 8 + i, r, 123) * 0.1
      const shade = `rgb(${Math.round(58 + l * 112)}, ${Math.round(64 + l * 112)}, ${Math.round(70 + l * 108)})`
      g.fillStyle = shade
      g.strokeStyle = shade
      g.lineWidth = 0.8
      g.beginPath()
      g.moveTo(top[0], top[1])
      g.lineTo(a[0], a[1])
      g.lineTo(b[0], b[1])
      g.closePath()
      g.fill()
      g.stroke()
    }
  }
  for (const [c, r] of cells) {
    // Grain de la pierre
    for (let k = 0; k < 9; k++) {
      g.fillStyle = k % 2 ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.2)'
      g.fillRect((c + cellHash(c, r, 130 + k)) * TILE, (r + cellHash(c, r, 140 + k)) * TILE, 1.4, 1.2)
    }
    // Fissure
    if (cellHash(c, r, 150) < 0.55) {
      let x = (c + 0.25 + cellHash(c, r, 151) * 0.5) * TILE
      let y = (r + 0.2 + cellHash(c, r, 152) * 0.2) * TILE
      g.strokeStyle = 'rgba(22, 26, 30, 0.6)'
      g.lineWidth = 1.1
      g.beginPath()
      g.moveTo(x, y)
      for (let k = 0; k < 3; k++) {
        x += (cellHash(c, r, 153 + k) - 0.5) * 12
        y += 4 + cellHash(c, r, 156 + k) * 4
        g.lineTo(x, y)
      }
      g.stroke()
    }
    // Mousse
    if (cellHash(c, r, 160) < 0.45) {
      const x = (c + 0.2 + cellHash(c, r, 161) * 0.6) * TILE
      const y = (r + 0.3 + cellHash(c, r, 162) * 0.5) * TILE
      for (let k = 0; k < 5; k++) {
        ellipse(g, x + (cellHash(c, r, 163 + k) - 0.5) * 13, y + (cellHash(c, r, 168 + k) - 0.5) * 8, 2 + cellHash(c, r, 173 + k) * 2.4, 1.8, k % 2 ? 'rgba(112, 140, 74, 0.6)' : 'rgba(78, 104, 54, 0.6)')
      }
    }
  }
  // Arête claire en haut, sombre en bas
  g.translate(0, 1.4)
  strokePath(g, shape, 'rgba(222, 230, 234, 0.3)', 1.4)
  g.restore()

  // Éclats de pierre au pied des faces libres
  for (const [c, r] of cells) {
    if (solid(c, r + 1) || cellHash(c, r, 180) > 0.6) continue
    for (let k = 0; k < 3; k++) {
      const x = (c + 0.15 + cellHash(c, r, 181 + k) * 0.7) * TILE
      const y = (r + 1) * TILE + 2 + cellHash(c, r, 184 + k) * 3
      const s = 1.3 + cellHash(c, r, 187 + k) * 1.5
      ellipse(g, x + 0.8, y + 1, s, s * 0.7, 'rgba(0, 0, 0, 0.35)')
      ellipse(g, x, y, s, s * 0.75, '#7b8388')
      ellipse(g, x - s * 0.3, y - s * 0.25, s * 0.4, s * 0.3, '#b4bcc0')
    }
  }
}

// ----------------------------------------------------------------- calque

interface Layer {
  terrain: Uint8Array
  scale: number
  canvas: HTMLCanvasElement
  water: Path2D
  waterCells: Pt[]
  mudCells: Pt[]
}

/** Dernier calque peint : refait seulement si la carte ou la résolution change. */
let layer: Layer | null = null

function paintLayer(terrain: Uint8Array, scale: number): Layer {
  const canvas = layer?.canvas ?? document.createElement('canvas')
  canvas.width = Math.round(WIDTH * scale)
  canvas.height = Math.round(HEIGHT * scale)
  const water = toPath(contours(terrain, T_WATER, 2, 5), true)
  const g = canvas.getContext('2d')
  if (g) {
    g.scale(scale, scale)
    paintMud(g, terrain, toPath(contours(terrain, T_MUD, 1, 5), true))
    paintWater(g, terrain, water)
    paintRocks(g, terrain)
  }
  return { terrain, scale, canvas, water, waterCells: cellsOf(terrain, T_WATER), mudCells: cellsOf(terrain, T_MUD) }
}

/** Terrain complet : calque fixe (boue, eau, rochers), puis reflets de l'eau et bulles de boue. */
export function drawTerrain(ctx: CanvasRenderingContext2D, state: GameState): void {
  const scale = ctx.getTransform().a
  if (!layer || layer.terrain !== state.terrain || layer.scale !== scale) layer = paintLayer(state.terrain, scale)
  ctx.drawImage(layer.canvas, 0, 0, WIDTH, HEIGHT)
  animateWater(ctx, layer.waterCells, layer.water, state.time)
  if (GFX.ambient) animateMud(ctx, layer.mudCells, state.time)
}
