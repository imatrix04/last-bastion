import { ENEMIES, JUMP, isBossKind, type EnemyKind } from './config/constants'
import { TURRET_BASE_MAX_LEVEL, TURRET_BRANCHES, TURRET_SPEC_LEVEL, isTurretBranch, turretForm, type Branch, type TurretForm } from './config/turrets'
import type { Enemy } from './types'

/** Dessin des ennemis et des tourelles. Les corps sont pré-rendus une fois (canvas hors écran), seules les parties animées sont tracées à chaque image. */

const TAU = Math.PI * 2
/** Sur-échantillonnage des sprites pré-rendus (net sur écrans HiDPI). */
const SC = 2

export function drawBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ratio: number, color: string): void {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)'
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2)
  ctx.fillStyle = color
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, ratio)), h)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, ratio)), Math.max(1, h * 0.35))
}

// ------------------------------------------------------------------- lueurs

const glowCache = new Map<string, HTMLCanvasElement>()

function glowSprite(color: string): HTMLCanvasElement {
  let c = glowCache.get(color)
  if (c) return c
  c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const g = c.getContext('2d')
  if (g) {
    g.fillStyle = color
    g.fillRect(0, 0, 64, 64)
    g.globalCompositeOperation = 'destination-in'
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    grad.addColorStop(0, 'rgba(0, 0, 0, 1)')
    grad.addColorStop(0.35, 'rgba(0, 0, 0, 0.5)')
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 64)
  }
  glowCache.set(color, c)
  return c
}

/** Halo doux. À utiliser avec `globalCompositeOperation = 'lighter'` pour un effet lumineux. */
export function drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number): void {
  const prev = ctx.globalAlpha
  const shadow = ctx.shadowColor
  ctx.shadowColor = 'transparent' // une lueur ne projette pas d'ombre
  ctx.globalAlpha = prev * alpha
  ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2)
  ctx.globalAlpha = prev
  ctx.shadowColor = shadow
}

// ------------------------------------------------------------ corps d'ennemis

type Painter = (g: CanvasRenderingContext2D, r: number, white: boolean) => void

const ink = (white: boolean): string => (white ? '#e0e0e0' : '#140d0d')
const tint = (color: string, white: boolean): string => (white ? '#ffffff' : color)

/** Palette d'une chair ou d'une carapace : clair (lumière), base, sombre (ombre), contre-jour. */
interface Pal {
  hi: string
  base: string
  lo: string
  rim: string
}

/** Hasard déterministe pour les textures pré-rendues. */
const rand = (n: number): number => {
  const v = Math.sin(n * 91.345 + 7.13) * 47453.5453
  return v - Math.floor(v)
}

/**
 * Volume organique : dégradé éclairé en haut à gauche, occlusion en bas à droite, liseré de contre-jour,
 * reflet humide, contour. Tout est découpé dans l'ellipse.
 */
function blob(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, p: Pal, white: boolean, line = 2.2): void {
  const R = Math.max(rx, ry)
  g.beginPath()
  g.ellipse(x, y, rx, ry, 0, 0, TAU)
  if (white) {
    g.fillStyle = '#ffffff'
    g.fill()
  } else {
    const grad = g.createRadialGradient(x - rx * 0.35, y - ry * 0.4, R * 0.05, x, y, R * 1.05)
    grad.addColorStop(0, p.hi)
    grad.addColorStop(0.5, p.base)
    grad.addColorStop(1, p.lo)
    g.fillStyle = grad
    g.fill()
    g.save()
    g.clip()
    // Liseré de contre-jour en bas à droite
    g.strokeStyle = p.rim
    g.globalAlpha = 0.55
    g.lineWidth = R * 0.16
    g.beginPath()
    g.ellipse(x - R * 0.1, y - R * 0.1, rx, ry, 0, 0, TAU)
    g.stroke()
    // Reflet humide
    g.globalAlpha = 1
    g.fillStyle = 'rgba(255, 255, 255, 0.38)'
    g.beginPath()
    g.ellipse(x - rx * 0.4, y - ry * 0.45, rx * 0.26, ry * 0.12, -0.55, 0, TAU)
    g.fill()
    g.fillStyle = 'rgba(255, 255, 255, 0.7)'
    g.beginPath()
    g.arc(x - rx * 0.52, y - ry * 0.5, R * 0.05, 0, TAU)
    g.fill()
    g.restore()
  }
  g.beginPath()
  g.ellipse(x, y, rx, ry, 0, 0, TAU)
  g.strokeStyle = ink(white)
  g.lineWidth = line
  g.stroke()
}

/** Petites taches (pores, écailles) découpées dans une ellipse. */
function speckle(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, n: number, size: number, seed: number): void {
  g.save()
  g.beginPath()
  g.ellipse(x, y, rx, ry, 0, 0, TAU)
  g.clip()
  g.fillStyle = color
  for (let i = 0; i < n; i++) {
    const a = rand(seed + i) * TAU
    const d = Math.sqrt(rand(seed + i * 3 + 1))
    const s = size * (0.5 + rand(seed + i * 7 + 2))
    g.beginPath()
    g.arc(x + Math.cos(a) * rx * d, y + Math.sin(a) * ry * d, s, 0, TAU)
    g.fill()
  }
  g.restore()
}

/** Pustule lumineuse (bioluminescence) : halo, bulbe, reflet. */
function pustule(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, core: string, white: boolean): void {
  if (white) return
  const halo = g.createRadialGradient(x, y, 0, x, y, s * 2.6)
  halo.addColorStop(0, color)
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)')
  g.globalAlpha = 0.5
  g.fillStyle = halo
  g.beginPath()
  g.arc(x, y, s * 2.6, 0, TAU)
  g.fill()
  g.globalAlpha = 1
  const bulb = g.createRadialGradient(x - s * 0.3, y - s * 0.3, 0, x, y, s)
  bulb.addColorStop(0, '#ffffff')
  bulb.addColorStop(0.4, core)
  bulb.addColorStop(1, color)
  g.fillStyle = bulb
  g.beginPath()
  g.arc(x, y, s, 0, TAU)
  g.fill()
  g.strokeStyle = 'rgba(0, 0, 0, 0.45)'
  g.lineWidth = 0.7
  g.stroke()
}

/** Pointe d'os ou de corne, dégradée de la base (sombre) à la pointe (claire). */
function spike(g: CanvasRenderingContext2D, a: number, rIn: number, rOut: number, half: number, base: string, tip: string, white: boolean, line = 1.8): void {
  const bx1 = Math.cos(a - half) * rIn
  const by1 = Math.sin(a - half) * rIn
  const bx2 = Math.cos(a + half) * rIn
  const by2 = Math.sin(a + half) * rIn
  const tx = Math.cos(a) * rOut
  const ty = Math.sin(a) * rOut
  g.beginPath()
  g.moveTo(bx1, by1)
  g.quadraticCurveTo(Math.cos(a - half * 0.3) * (rIn + rOut) * 0.5, Math.sin(a - half * 0.3) * (rIn + rOut) * 0.5, tx, ty)
  g.quadraticCurveTo(Math.cos(a + half * 0.6) * (rIn + rOut) * 0.5, Math.sin(a + half * 0.6) * (rIn + rOut) * 0.5, bx2, by2)
  g.closePath()
  if (white) g.fillStyle = '#ffffff'
  else {
    const grad = g.createLinearGradient(Math.cos(a) * rIn, Math.sin(a) * rIn, tx, ty)
    grad.addColorStop(0, base)
    grad.addColorStop(1, tip)
    g.fillStyle = grad
  }
  g.fill()
  g.strokeStyle = ink(white)
  g.lineWidth = line
  g.stroke()
}

/** Plaque de carapace en croissant (segment dorsal), ombrée. */
function plate(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, light: string, dark: string, white: boolean, line = 1.4): void {
  g.beginPath()
  g.ellipse(x, y, rx, ry, 0, 0, TAU)
  if (white) g.fillStyle = '#ffffff'
  else {
    const grad = g.createLinearGradient(x - rx, y - ry, x + rx, y + ry)
    grad.addColorStop(0, light)
    grad.addColorStop(1, dark)
    g.fillStyle = grad
  }
  g.fill()
  g.strokeStyle = ink(white)
  g.lineWidth = line
  g.stroke()
  if (!white) {
    g.strokeStyle = 'rgba(255, 255, 255, 0.28)'
    g.lineWidth = 0.8
    g.beginPath()
    g.ellipse(x, y, rx * 0.78, ry * 0.82, 0, Math.PI * 1.1, Math.PI * 1.55)
    g.stroke()
  }
}

/** Œil de base (le halo animé est ajouté par drawFront). */
function eye(g: CanvasRenderingContext2D, x: number, y: number, s: number, iris: string, white: boolean): void {
  g.fillStyle = tint('#1a0505', white)
  g.beginPath()
  g.arc(x, y, s * 1.25, 0, TAU)
  g.fill()
  if (white) return
  const grad = g.createRadialGradient(x - s * 0.25, y - s * 0.25, 0, x, y, s)
  grad.addColorStop(0, '#ffffff')
  grad.addColorStop(0.35, iris)
  grad.addColorStop(1, iris)
  g.fillStyle = grad
  g.beginPath()
  g.arc(x, y, s, 0, TAU)
  g.fill()
}

function triangle(g: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): void {
  g.beginPath()
  g.moveTo(ax, ay)
  g.lineTo(bx, by)
  g.lineTo(cx, cy)
  g.closePath()
}

/** Rôdeur : goule voûtée, dos couvert de plaques, pustules lumineuses, mâchoire ouverte. */
const paintGrunt: Painter = (g, r, white) => {
  blob(g, -0.12 * r, 0, 0.95 * r, 0.86 * r, { hi: '#d8f59a', base: '#86bb45', lo: '#3c6316', rim: '#e9ff9e' }, white)
  if (!white) speckle(g, -0.12 * r, 0, 0.95 * r, 0.86 * r, 'rgba(40, 70, 14, 0.35)', 14, 0.06 * r, 11)
  for (let i = 0; i < 3; i++) plate(g, (-0.7 + i * 0.3) * r, 0, 0.26 * r, (0.5 - i * 0.04) * r, '#7da944', '#2f4d12', white)
  pustule(g, -0.55 * r, -0.5 * r, 0.1 * r, '#c6ff00', '#f4ff81', white)
  pustule(g, -0.35 * r, 0.55 * r, 0.08 * r, '#c6ff00', '#f4ff81', white)
  pustule(g, -0.85 * r, 0.2 * r, 0.07 * r, '#c6ff00', '#f4ff81', white)
  blob(g, 0.62 * r, 0, 0.46 * r, 0.44 * r, { hi: '#e6f9b4', base: '#9ccc65', lo: '#4f7d22', rim: '#f0ffc0' }, white, 2)
  // Gueule et crocs
  g.fillStyle = tint('#2b0c0c', white)
  g.beginPath()
  g.ellipse(0.98 * r, 0, 0.09 * r, 0.2 * r, 0, 0, TAU)
  g.fill()
  g.fillStyle = tint('#fff8e1', white)
  for (const s of [-1, 1]) {
    triangle(g, 0.94 * r, s * 0.15 * r, 1.08 * r, s * 0.1 * r, 0.96 * r, s * 0.05 * r)
    g.fill()
  }
  for (const s of [-1, 1]) eye(g, 0.82 * r, s * 0.2 * r, 0.11 * r, '#ff3d3d', white)
}

/** Coureur : prédateur effilé, crête d'épines rabattues, rayures, longue queue. */
const paintRunner: Painter = (g, r, white) => {
  // Queue
  g.beginPath()
  g.moveTo(-0.9 * r, -0.3 * r)
  g.quadraticCurveTo(-1.4 * r, -0.1 * r, -1.62 * r, 0)
  g.quadraticCurveTo(-1.4 * r, 0.1 * r, -0.9 * r, 0.3 * r)
  g.closePath()
  g.fillStyle = tint('#c4620f', white)
  g.fill()
  g.strokeStyle = ink(white)
  g.lineWidth = 1.5
  g.stroke()
  // Épines rabattues vers l'arrière
  for (const s of [-1, 1]) {
    for (const x of [0.15, -0.35, -0.8]) {
      g.beginPath()
      g.moveTo((x + 0.15) * r, s * 0.45 * r)
      g.quadraticCurveTo((x - 0.1) * r, s * 0.8 * r, (x - 0.5) * r, s * 1.02 * r)
      g.quadraticCurveTo((x - 0.25) * r, s * 0.62 * r, (x - 0.3) * r, s * 0.42 * r)
      g.closePath()
      if (white) g.fillStyle = '#ffffff'
      else {
        const grad = g.createLinearGradient(x * r, s * 0.45 * r, (x - 0.5) * r, s * r)
        grad.addColorStop(0, '#9a4a08')
        grad.addColorStop(1, '#ffe0a3')
        g.fillStyle = grad
      }
      g.fill()
      g.strokeStyle = ink(white)
      g.lineWidth = 1.3
      g.stroke()
    }
  }
  blob(g, -0.15 * r, 0, 1.25 * r, 0.6 * r, { hi: '#fff0c8', base: '#ffad42', lo: '#b8600e', rim: '#fff3c4' }, white)
  // Rayures de camouflage
  if (!white) {
    g.save()
    g.beginPath()
    g.ellipse(-0.15 * r, 0, 1.25 * r, 0.6 * r, 0, 0, TAU)
    g.clip()
    g.fillStyle = 'rgba(110, 45, 5, 0.55)'
    for (let i = 0; i < 4; i++) {
      const x = (-1.0 + i * 0.42) * r
      g.beginPath()
      g.moveTo(x, -0.7 * r)
      g.quadraticCurveTo(x + 0.18 * r, 0, x, 0.7 * r)
      g.lineTo(x + 0.1 * r, 0.7 * r)
      g.quadraticCurveTo(x + 0.3 * r, 0, x + 0.1 * r, -0.7 * r)
      g.closePath()
      g.fill()
    }
    g.restore()
  }
  blob(g, 0.95 * r, 0, 0.4 * r, 0.36 * r, { hi: '#fff3d0', base: '#ffbe5c', lo: '#b8600e', rim: '#fff3c4' }, white, 1.8)
  for (const s of [-1, 1]) eye(g, 1.12 * r, s * 0.16 * r, 0.09 * r, '#fff59d', white)
}

/** Brute : colosse violet bardé de ferraille, épaulières rivetées, plaque dorsale, cornes recourbées. */
const paintBrute: Painter = (g, r, white) => {
  blob(g, 0, 0, 1.0 * r, 1.1 * r, { hi: '#ecc4f5', base: '#b05cc4', lo: '#4f1d60', rim: '#f3d0ff' }, white, 2.4)
  // Cicatrices
  if (!white) {
    g.strokeStyle = 'rgba(60, 15, 70, 0.6)'
    g.lineWidth = 1.1
    for (const [x1, y1, x2, y2] of [[-0.2, 0.55, 0.25, 0.35], [0.1, -0.6, -0.25, -0.3]]) {
      g.beginPath()
      g.moveTo(x1 * r, y1 * r)
      g.lineTo(x2 * r, y2 * r)
      g.stroke()
      for (let k = 1; k < 4; k++) {
        const mx = x1 + ((x2 - x1) * k) / 4
        const my = y1 + ((y2 - y1) * k) / 4
        g.beginPath()
        g.moveTo((mx - 0.06) * r, (my - 0.06) * r)
        g.lineTo((mx + 0.06) * r, (my + 0.06) * r)
        g.stroke()
      }
    }
  }
  // Plaque dorsale en métal
  g.beginPath()
  g.roundRect(-0.85 * r, -0.5 * r, 0.7 * r, 1.0 * r, 0.18 * r)
  if (white) g.fillStyle = '#ffffff'
  else {
    const m = g.createLinearGradient(-0.85 * r, -0.5 * r, -0.15 * r, 0.5 * r)
    m.addColorStop(0, '#cfd8dc')
    m.addColorStop(0.5, '#78909c')
    m.addColorStop(1, '#37474f')
    g.fillStyle = m
  }
  g.fill()
  g.strokeStyle = ink(white)
  g.lineWidth = 1.6
  g.stroke()
  g.fillStyle = tint('#263238', white)
  for (const [x, y] of [[-0.72, -0.36], [-0.28, -0.36], [-0.72, 0.36], [-0.28, 0.36]]) {
    g.beginPath()
    g.arc(x * r, y * r, 0.06 * r, 0, TAU)
    g.fill()
  }
  // Épaulières
  for (const s of [-1, 1]) {
    blob(g, 0.05 * r, s * 1.0 * r, 0.44 * r, 0.42 * r, { hi: '#ffffff', base: '#90a4ae', lo: '#37474f', rim: '#eceff1' }, white, 2)
    g.fillStyle = tint('#263238', white)
    for (const a of [0, 2.1, 4.2]) {
      g.beginPath()
      g.arc(0.05 * r + Math.cos(a) * 0.24 * r, s * 1.0 * r + Math.sin(a) * 0.24 * r, 0.05 * r, 0, TAU)
      g.fill()
    }
  }
  blob(g, 0.72 * r, 0, 0.42 * r, 0.4 * r, { hi: '#e8b8f2', base: '#c47ad3', lo: '#5e2470', rim: '#f6d8ff' }, white, 2)
  // Cornes recourbées
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(0.6 * r, s * 0.32 * r)
    g.quadraticCurveTo(1.05 * r, s * 0.55 * r, 1.25 * r, s * 1.0 * r)
    g.quadraticCurveTo(1.0 * r, s * 0.48 * r, 0.9 * r, s * 0.28 * r)
    g.closePath()
    if (white) g.fillStyle = '#ffffff'
    else {
      const h = g.createLinearGradient(0.6 * r, 0, 1.25 * r, s * r)
      h.addColorStop(0, '#8d7b68')
      h.addColorStop(1, '#fff8e1')
      g.fillStyle = h
    }
    g.fill()
    g.strokeStyle = ink(white)
    g.lineWidth = 1.5
    g.stroke()
  }
  for (const s of [-1, 1]) eye(g, 0.95 * r, s * 0.14 * r, 0.08 * r, '#ff1744', white)
}

/** Éclateur : cellule gélatineuse translucide, membrane irisée, bulles (les noyaux sont animés par drawFront). */
const paintSplitter: Painter = (g, r, white) => {
  g.beginPath()
  g.arc(0, 0, r, 0, TAU)
  if (white) {
    g.fillStyle = '#ffffff'
    g.fill()
  } else {
    const gel = g.createRadialGradient(-0.3 * r, -0.35 * r, 0.05 * r, 0, 0, r)
    gel.addColorStop(0, 'rgba(220, 255, 245, 0.95)')
    gel.addColorStop(0.45, 'rgba(50, 205, 170, 0.85)')
    gel.addColorStop(0.85, 'rgba(14, 130, 104, 0.9)')
    gel.addColorStop(1, 'rgba(8, 80, 64, 0.95)')
    g.fillStyle = gel
    g.fill()
    g.save()
    g.clip()
    // Cytoplasme plus dense au centre
    const core = g.createRadialGradient(0.05 * r, 0.05 * r, 0, 0, 0, 0.7 * r)
    core.addColorStop(0, 'rgba(5, 70, 55, 0.45)')
    core.addColorStop(1, 'rgba(5, 70, 55, 0)')
    g.fillStyle = core
    g.fillRect(-r, -r, 2 * r, 2 * r)
    // Bulles
    for (let i = 0; i < 7; i++) {
      const a = rand(40 + i) * TAU
      const d = 0.3 + rand(50 + i) * 0.55
      const s = (0.04 + rand(60 + i) * 0.06) * r
      const bx = Math.cos(a) * d * r
      const by = Math.sin(a) * d * r
      g.strokeStyle = 'rgba(200, 255, 240, 0.55)'
      g.lineWidth = 0.7
      g.beginPath()
      g.arc(bx, by, s, 0, TAU)
      g.stroke()
      g.fillStyle = 'rgba(255, 255, 255, 0.7)'
      g.beginPath()
      g.arc(bx - s * 0.35, by - s * 0.35, s * 0.3, 0, TAU)
      g.fill()
    }
    // Membrane irisée en contre-jour
    g.strokeStyle = 'rgba(160, 255, 230, 0.6)'
    g.lineWidth = 0.18 * r
    g.beginPath()
    g.arc(-0.1 * r, -0.1 * r, r, 0, TAU)
    g.stroke()
    g.restore()
  }
  g.strokeStyle = ink(white)
  g.lineWidth = 2.4
  g.beginPath()
  g.arc(0, 0, r, 0, TAU)
  g.stroke()
  g.strokeStyle = tint('rgba(255, 255, 255, 0.55)', white)
  g.lineWidth = 1.6
  g.beginPath()
  g.arc(-0.12 * r, -0.18 * r, 0.72 * r, Math.PI * 1.05, Math.PI * 1.6)
  g.stroke()
}

/** Araignée : abdomen segmenté et velu, sablier incandescent, céphalothorax cuirassé, chélicères. */
const paintSpider: Painter = (g, r, white) => {
  // Poils autour de l'abdomen
  g.strokeStyle = tint('#1a0d20', white)
  g.lineWidth = 1
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU
    const x = -0.6 * r + Math.cos(a) * 0.92 * r
    const y = Math.sin(a) * 0.8 * r
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a + 0.3) * 0.16 * r, y + Math.sin(a + 0.3) * 0.16 * r)
    g.stroke()
  }
  blob(g, -0.6 * r, 0, 0.95 * r, 0.82 * r, { hi: '#7a5080', base: '#2d1a35', lo: '#0b0510', rim: '#a06aa8' }, white, 2.4)
  if (!white) {
    // Segments
    g.save()
    g.beginPath()
    g.ellipse(-0.6 * r, 0, 0.95 * r, 0.82 * r, 0, 0, TAU)
    g.clip()
    g.strokeStyle = 'rgba(0, 0, 0, 0.45)'
    g.lineWidth = 1.2
    for (const x of [-1.1, -0.75, -0.4]) {
      g.beginPath()
      g.ellipse(x * r + 0.9 * r, 0, 0.9 * r, 0.9 * r, 0, Math.PI * 0.72, Math.PI * 1.28)
      g.stroke()
    }
    g.restore()
    // Sablier incandescent
    const hg = g.createLinearGradient(-0.95 * r, 0, -0.15 * r, 0)
    hg.addColorStop(0, '#b71c1c')
    hg.addColorStop(0.5, '#ff6e6e')
    hg.addColorStop(1, '#b71c1c')
    g.fillStyle = hg
    g.beginPath()
    g.moveTo(-0.95 * r, -0.28 * r)
    g.lineTo(-0.55 * r, -0.04 * r)
    g.lineTo(-0.15 * r, -0.28 * r)
    g.lineTo(-0.15 * r, 0.28 * r)
    g.lineTo(-0.55 * r, 0.04 * r)
    g.lineTo(-0.95 * r, 0.28 * r)
    g.closePath()
    g.fill()
    g.strokeStyle = 'rgba(255, 200, 200, 0.5)'
    g.lineWidth = 0.7
    g.stroke()
  }
  blob(g, 0.45 * r, 0, 0.62 * r, 0.55 * r, { hi: '#6d4a75', base: '#2a1833', lo: '#0b0510', rim: '#9a68a3' }, white, 2.4)
  if (!white) {
    g.strokeStyle = 'rgba(0, 0, 0, 0.5)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(0.05 * r, 0)
    g.lineTo(0.62 * r, 0)
    g.stroke()
  }
  // Chélicères
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(0.85 * r, s * 0.12 * r)
    g.quadraticCurveTo(1.35 * r, s * 0.15 * r, 1.25 * r, s * 0.5 * r)
    g.quadraticCurveTo(1.05 * r, s * 0.28 * r, 0.85 * r, s * 0.3 * r)
    g.closePath()
    if (white) g.fillStyle = '#ffffff'
    else {
      const f = g.createLinearGradient(0.85 * r, 0, 1.3 * r, s * 0.5 * r)
      f.addColorStop(0, '#5d4037')
      f.addColorStop(1, '#fff3e0')
      g.fillStyle = f
    }
    g.fill()
    g.strokeStyle = ink(white)
    g.lineWidth = 1.4
    g.stroke()
  }
}

/** Cracheur : corps nervuré, poche d'acide translucide où bouillonne le venin, gueule annelée de dents. */
const paintSpitter: Painter = (g, r, white) => {
  blob(g, -0.35 * r, 0, 0.95 * r, 0.9 * r, { hi: '#f0ffc2', base: '#8fc23a', lo: '#3a560c', rim: '#f4ffb0' }, white, 2.4)
  if (!white) {
    // Poche d'acide : liquide luminescent sous une peau translucide
    g.save()
    g.beginPath()
    g.ellipse(-0.45 * r, 0, 0.62 * r, 0.6 * r, 0, 0, TAU)
    g.clip()
    const acid = g.createRadialGradient(-0.5 * r, 0.1 * r, 0, -0.45 * r, 0, 0.62 * r)
    acid.addColorStop(0, 'rgba(244, 255, 129, 0.95)')
    acid.addColorStop(0.6, 'rgba(178, 255, 89, 0.75)')
    acid.addColorStop(1, 'rgba(80, 140, 20, 0.6)')
    g.fillStyle = acid
    g.fillRect(-1.1 * r, -0.7 * r, 1.3 * r, 1.4 * r)
    for (let i = 0; i < 6; i++) {
      g.fillStyle = 'rgba(255, 255, 220, 0.75)'
      g.beginPath()
      g.arc((-0.8 + rand(i + 5) * 0.7) * r, (-0.4 + rand(i + 15) * 0.8) * r, (0.03 + rand(i + 25) * 0.05) * r, 0, TAU)
      g.fill()
    }
    g.restore()
    g.strokeStyle = 'rgba(40, 70, 10, 0.7)'
    g.lineWidth = 1.2
    g.beginPath()
    g.ellipse(-0.45 * r, 0, 0.62 * r, 0.6 * r, 0, 0, TAU)
    g.stroke()
    g.fillStyle = 'rgba(255, 255, 255, 0.45)'
    g.beginPath()
    g.ellipse(-0.65 * r, -0.32 * r, 0.2 * r, 0.08 * r, -0.5, 0, TAU)
    g.fill()
  }
  blob(g, 0.5 * r, 0, 0.62 * r, 0.55 * r, { hi: '#e2f8a8', base: '#7cb342', lo: '#2c4712', rim: '#eaffb0' }, white, 2.2)
  // Nervures de la tête
  if (!white) {
    g.strokeStyle = 'rgba(30, 55, 10, 0.55)'
    g.lineWidth = 1
    for (const s of [-1, 0, 1]) {
      g.beginPath()
      g.moveTo(0.15 * r, s * 0.3 * r)
      g.quadraticCurveTo(0.5 * r, s * 0.4 * r, 0.75 * r, s * 0.18 * r)
      g.stroke()
    }
  }
  for (const s of [-1, 1]) eye(g, 0.62 * r, s * 0.24 * r, 0.08 * r, '#ff1744', white)
  // Gueule annelée
  g.fillStyle = tint('#1b3209', white)
  g.strokeStyle = ink(white)
  g.lineWidth = 1.4
  g.beginPath()
  g.ellipse(0.98 * r, 0, 0.26 * r, 0.3 * r, 0, 0, TAU)
  g.fill()
  g.stroke()
  g.fillStyle = tint('#f9fbe7', white)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU
    const cx = 0.98 * r
    triangle(g, cx + Math.cos(a - 0.3) * 0.24 * r, Math.sin(a - 0.3) * 0.27 * r, cx + Math.cos(a) * 0.1 * r, Math.sin(a) * 0.12 * r, cx + Math.cos(a + 0.3) * 0.24 * r, Math.sin(a + 0.3) * 0.27 * r)
    g.fill()
  }
}

/** Sauteur : batracien rose tacheté, ventre clair, gros yeux globuleux. */
const paintJumper: Painter = (g, r, white) => {
  blob(g, -0.1 * r, 0, 1.0 * r, 0.8 * r, { hi: '#ffe0ec', base: '#f48fb1', lo: '#8f2f58', rim: '#ffd6e6' }, white, 2.2)
  if (!white) {
    g.fillStyle = 'rgba(140, 30, 80, 0.45)'
    for (const [x, y, s] of [[-0.6, -0.35, 0.16], [-0.3, 0.42, 0.12], [-0.75, 0.25, 0.1], [0.05, -0.45, 0.09], [-0.15, 0.05, 0.11]]) {
      g.beginPath()
      g.ellipse(x * r, y * r, s * r, s * 0.8 * r, x, 0, TAU)
      g.fill()
    }
  }
  blob(g, 0.55 * r, 0, 0.5 * r, 0.45 * r, { hi: '#ffd6e6', base: '#ec6f9f', lo: '#7d2650', rim: '#ffd6e6' }, white, 2)
  // Yeux globuleux
  for (const s of [-1, 1]) {
    blob(g, 0.68 * r, s * 0.3 * r, 0.2 * r, 0.2 * r, { hi: '#fff9c4', base: '#ffee58', lo: '#c49000', rim: '#ffffff' }, white, 1.4)
    g.fillStyle = tint('#1a0a10', white)
    g.beginPath()
    g.ellipse(0.74 * r, s * 0.3 * r, 0.05 * r, 0.12 * r, 0, 0, TAU)
    g.fill()
  }
  // Bouche
  g.strokeStyle = tint('#5a1033', white)
  g.lineWidth = 1.2
  g.beginPath()
  g.arc(0.7 * r, 0, 0.32 * r, -0.45, 0.45)
  g.stroke()
}

/** Corps de Colosse : couronne de pointes d'os, carapace annelée, défenses. */
function paintColossus(g: CanvasRenderingContext2D, r: number, white: boolean, rage: boolean): void {
  const n = rage ? 14 : 10
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + Math.PI / n
    const long = !rage || i % 2 === 0
    spike(g, a, 0.9 * r, (long ? (rage ? 1.62 : 1.42) : 1.3) * r, rage ? 0.17 : 0.22, rage ? '#4a0d00' : '#6d4c41', rage && long ? '#ffab40' : '#fff8e1', white, 2)
  }
  blob(g, 0, 0, r, r, rage ? { hi: '#ff7043', base: '#8e0000', lo: '#1f0000', rim: '#ff8a65' } : { hi: '#ff8a7a', base: '#d32f2f', lo: '#5c0000', rim: '#ffab91' }, white, 4)
  // Carapace annelée : plaques en anneau autour du cœur
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.2
    g.save()
    g.rotate(a)
    g.beginPath()
    g.arc(0, 0, 0.82 * r, -0.32, 0.32)
    g.arc(0, 0, 0.52 * r, 0.3, -0.3, true)
    g.closePath()
    if (white) g.fillStyle = '#ffffff'
    else {
      const p = g.createRadialGradient(0, 0, 0.5 * r, 0, 0, 0.85 * r)
      p.addColorStop(0, rage ? '#3b0a0a' : '#7f1d1d')
      p.addColorStop(1, rage ? '#6b1a10' : '#b23a3a')
      g.fillStyle = p
    }
    g.fill()
    g.strokeStyle = ink(white)
    g.lineWidth = 1.6
    g.stroke()
    if (!white) {
      g.strokeStyle = 'rgba(255, 255, 255, 0.18)'
      g.lineWidth = 0.9
      g.beginPath()
      g.arc(0, 0, 0.78 * r, -0.26, 0.26)
      g.stroke()
    }
    g.restore()
  }
  // Masque frontal
  blob(g, 0.5 * r, 0, 0.42 * r, 0.5 * r, rage ? { hi: '#8d6e63', base: '#3e2723', lo: '#120806', rim: '#ff7043' } : { hi: '#efebe9', base: '#a1887f', lo: '#4e342e', rim: '#ffe0b2' }, white, 2)
  // Défenses
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(0.62 * r, s * 0.42 * r)
    g.quadraticCurveTo(1.15 * r, s * 0.55 * r, (rage ? 1.45 : 1.25) * r, s * (rage ? 1.05 : 0.95) * r)
    g.quadraticCurveTo(1.0 * r, s * 0.4 * r, 0.9 * r, s * 0.22 * r)
    g.closePath()
    if (white) g.fillStyle = '#ffffff'
    else {
      const tg = g.createLinearGradient(0.6 * r, 0, 1.3 * r, s * r)
      tg.addColorStop(0, '#8d7b68')
      tg.addColorStop(1, '#fffde7')
      g.fillStyle = tg
    }
    g.fill()
    g.strokeStyle = ink(white)
    g.lineWidth = 2
    g.stroke()
  }
}

const paintBoss: Painter = (g, r, white) => paintColossus(g, r, white, false)
const paintRageBoss: Painter = (g, r, white) => paintColossus(g, r, white, true)

const PAINTERS: Record<EnemyKind, Painter> = {
  spider: paintSpider,
  spitter: paintSpitter,
  jumper: paintJumper,
  grunt: paintGrunt,
  runner: paintRunner,
  brute: paintBrute,
  splitter: paintSplitter,
  boss: paintBoss,
  rageboss: paintRageBoss
}

const spriteCache = new Map<string, HTMLCanvasElement>()

const visualRadius = (e: Enemy): number => (isBossKind(e.kind) ? e.radius * 1.5 : e.radius)
const spriteHalf = (r: number): number => Math.ceil(r * 1.7)

function enemySprite(kind: EnemyKind, r: number, white: boolean): HTMLCanvasElement {
  const key = `${kind}:${white ? 'w' : 'n'}`
  let c = spriteCache.get(key)
  if (c) return c
  const half = spriteHalf(r)
  c = document.createElement('canvas')
  c.width = half * 2 * SC
  c.height = half * 2 * SC
  const g = c.getContext('2d')
  if (g) {
    g.scale(SC, SC)
    g.translate(half, half)
    g.lineJoin = 'round'
    PAINTERS[kind](g, r, white)
  }
  spriteCache.set(key, c)
  return c
}

// ------------------------------------------------------ parties animées

/** Membre : contour sombre + couleur, extrémités rondes. */
function limb(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, w: number, color: string, white: boolean): void {
  ctx.lineCap = 'round'
  ctx.strokeStyle = ink(white)
  ctx.lineWidth = w + 2.4
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  ctx.strokeStyle = tint(color, white)
  ctx.lineWidth = w
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  if (white) return
  // Reflet le long du membre (côté éclairé, en haut à gauche de l'écran)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
  ctx.lineWidth = Math.max(0.6, w * 0.28)
  const len = Math.hypot(x2 - x1, y2 - y1) || 1
  const ox = (-(y2 - y1) / len) * w * 0.22
  const oy = ((x2 - x1) / len) * w * 0.22
  ctx.beginPath()
  ctx.moveTo(x1 - ox, y1 - oy)
  ctx.lineTo(x2 - ox, y2 - oy)
  ctx.stroke()
}

function fist(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, white: boolean): void {
  // Griffes vers l'avant
  ctx.fillStyle = tint('#fff8e1', white)
  ctx.strokeStyle = ink(white)
  ctx.lineWidth = 1
  for (const k of [-1, 0, 1]) {
    ctx.beginPath()
    ctx.moveTo(x + r * 0.6, y + k * r * 0.5 - r * 0.18)
    ctx.lineTo(x + r * 1.45, y + k * r * 0.62)
    ctx.lineTo(x + r * 0.6, y + k * r * 0.5 + r * 0.18)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  if (white) ctx.fillStyle = '#ffffff'
  else {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r)
    g.addColorStop(0, 'rgba(255, 255, 255, 0.55)')
    g.addColorStop(0.35, color)
    g.addColorStop(1, color)
    ctx.fillStyle = g
  }
  ctx.fill()
  ctx.lineWidth = 2
  ctx.stroke()
}

/** Bras et jambes, dessinés sous le corps (repère de l'ennemi : x vers l'avant). */
function drawLimbs(ctx: CanvasRenderingContext2D, e: Enemy, r: number, ph: number, white: boolean): void {
  const atk = e.attacking
  switch (e.kind) {
    case 'spider': {
      // 8 pattes à deux segments, en marche alternée ; quand elle crache, les pattes avant se dressent.
      const casting = e.cast > 0
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const baseX = (0.7 - i * 0.42) * r
          const phase = ph * 1.3 + i * 1.6 + (s > 0 ? Math.PI : 0)
          const step = Math.sin(phase) * 0.28 * r
          const lift = Math.max(0, Math.cos(phase)) * 0.15 * r
          let kneeX = baseX + (i < 2 ? 0.55 : -0.25 - (i - 2) * 0.2) * r + step * 0.4
          let kneeY = s * (0.95 + i * 0.08) * r - lift * s
          let footX = baseX + (i < 2 ? 1.05 - i * 0.2 : -0.9 - (i - 3) * 0.2) * r + step
          let footY = s * (1.95 + (i === 1 || i === 2 ? 0.15 : 0)) * r
          if (casting && i === 0) {
            kneeX += 0.35 * r
            kneeY = s * 0.65 * r
            footX += 0.45 * r
            footY = s * 0.5 * r
          }
          limb(ctx, baseX, s * 0.35 * r, kneeX, kneeY, 0.22 * r, '#2a1836', white)
          limb(ctx, kneeX, kneeY, footX, footY, 0.15 * r, '#3a2248', white)
        }
      }
      break
    }
    case 'jumper': {
      // Pattes arrière repliées au sol, détendues pendant le bond
      const air = e.jump > 0
      for (const s of [-1, 1]) {
        const kneeX = air ? -0.9 * r : -0.2 * r
        const footX = air ? -1.5 * r : -0.7 * r
        limb(ctx, -0.3 * r, s * 0.5 * r, kneeX, s * 0.95 * r, 0.3 * r, '#c2467a', white)
        limb(ctx, kneeX, s * 0.95 * r, footX, s * (air ? 0.55 : 1.0) * r, 0.2 * r, '#e0608f', white)
        limb(ctx, 0.5 * r, s * 0.35 * r, 0.95 * r, s * 0.6 * r, 0.16 * r, '#e0608f', white)
      }
      break
    }
    case 'grunt': {
      const sw = Math.sin(ph)
      ctx.fillStyle = tint('#3e5a1c', white)
      for (const s of [-1, 1]) {
        ctx.beginPath()
        ctx.ellipse(sw * s * 0.4 * r, s * 0.8 * r, 0.26 * r, 0.17 * r, 0, 0, TAU)
        ctx.fill()
      }
      const reach = atk ? 0.25 + 0.2 * Math.abs(Math.sin(ph * 1.6)) : 0
      for (const s of [-1, 1]) {
        const hx = (1.0 + reach + 0.2 * Math.sin(ph + (s > 0 ? Math.PI : 0))) * r
        const hy = s * 0.55 * r
        limb(ctx, 0.3 * r, s * 0.7 * r, hx, hy, 0.34 * r, '#6f9a35', white)
        fist(ctx, hx, hy, 0.22 * r, '#9ccc65', white)
      }
      break
    }
    case 'runner': {
      for (const s of [-1, 1]) {
        for (let k = 0; k < 2; k++) {
          const a = Math.sin(ph * 1.6 + k * Math.PI + (s > 0 ? 0.8 : 0))
          const bx = (0.45 - k * 0.8) * r
          limb(ctx, bx, s * 0.45 * r, bx + a * 0.75 * r, s * 1.1 * r, 0.22 * r, '#b85d0e', white)
        }
      }
      break
    }
    case 'brute': {
      const reach = atk ? 0.3 * Math.abs(Math.sin(ph * 1.3)) : 0
      for (const s of [-1, 1]) {
        const hx = (1.0 + reach + 0.14 * Math.sin(ph + (s > 0 ? Math.PI : 0))) * r
        const hy = s * 1.0 * r
        limb(ctx, 0.05 * r, s * 0.95 * r, hx, hy, 0.5 * r, '#8e44a5', white)
        fist(ctx, hx, hy, 0.38 * r, '#a755bb', white)
      }
      break
    }
    case 'boss':
    case 'rageboss': {
      const rage = e.kind === 'rageboss'
      const reach = atk ? (rage ? 0.45 : 0.3) * Math.abs(Math.sin(ph * (rage ? 1.9 : 1.3))) : 0
      for (const s of [-1, 1]) {
        const hx = (1.05 + reach + 0.1 * Math.sin(ph + (s > 0 ? Math.PI : 0))) * r
        const hy = s * 0.95 * r
        limb(ctx, 0.1 * r, s * 0.85 * r, hx, hy, 0.4 * r, rage ? '#5d0000' : '#9b1c1c', white)
        fist(ctx, hx, hy, rage ? 0.38 * r : 0.3 * r, rage ? '#b71c1c' : '#c62828', white)
      }
      break
    }
    default:
      break
  }
}

/** Yeux qui brillent, noyaux de l'Éclateur, fissures du Colosse : dessinés par-dessus le corps. */
function drawFront(ctx: CanvasRenderingContext2D, e: Enemy, r: number, ph: number, t: number, white: boolean): void {
  switch (e.kind) {
    case 'spider': {
      if (white) break
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      const pulse = 0.65 + 0.35 * Math.sin(t * 6 + e.id)
      const eyes: Array<[number, number, number]> = [
        [0.78, -0.2, 0.1],
        [0.78, 0.2, 0.1],
        [0.62, -0.34, 0.07],
        [0.62, 0.34, 0.07],
        [0.88, -0.07, 0.05],
        [0.88, 0.07, 0.05]
      ]
      for (const [ex, ey, er] of eyes) drawGlow(ctx, ex * r, ey * r, er * r * 6, '#ff1744', 0.55 * pulse)
      if (e.cast > 0) drawGlow(ctx, 1.25 * r, 0, r * 1.3, '#e8eaf6', 0.8)
      ctx.restore()
      ctx.fillStyle = '#ff5252'
      for (const [ex, ey, er] of eyes) {
        ctx.beginPath()
        ctx.arc(ex * r, ey * r, er * r, 0, TAU)
        ctx.fill()
      }
      ctx.fillStyle = '#fff'
      for (const s of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(0.8 * r, s * 0.2 * r, 0.035 * r, 0, TAU)
        ctx.fill()
      }
      break
    }
    case 'jumper': {
      if (white) break
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (const s of [-1, 1]) drawGlow(ctx, 0.7 * r, s * 0.3 * r, 0.5 * r, '#ffee58', 0.55)
      ctx.restore()
      break
    }
    case 'spitter': {
      if (white) break
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (const s of [-1, 1]) drawGlow(ctx, 0.62 * r, s * 0.22 * r, 0.5 * r, '#ff1744', 0.55)
      // Poche de venin qui gonfle pendant la préparation du tir
      drawGlow(ctx, 1.0 * r, 0, r * (e.cast > 0 ? 1.7 : 0.9), '#b2ff59', e.cast > 0 ? 0.9 : 0.4)
      ctx.restore()
      break
    }
    case 'splitter': {
      const spin = t * 0.5 + e.id
      for (let i = 0; i < 4; i++) {
        const a = spin + (i * Math.PI) / 2 + Math.PI / 4
        const nx = Math.cos(a) * 0.4 * r
        const ny = Math.sin(a) * 0.4 * r
        const nr = 0.25 * r * (1 + 0.18 * Math.sin(ph * 2 + i * 1.5))
        ctx.fillStyle = white ? '#e0f2f1' : 'rgba(10, 92, 73, 0.88)'
        ctx.beginPath()
        ctx.arc(nx, ny, nr, 0, TAU)
        ctx.fill()
        if (!white) {
          ctx.fillStyle = 'rgba(127, 255, 212, 0.6)'
          ctx.beginPath()
          ctx.arc(nx - nr * 0.3, ny - nr * 0.3, nr * 0.35, 0, TAU)
          ctx.fill()
        }
      }
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(0.72 * r, s * 0.3 * r, 0.16 * r, 0, TAU)
        ctx.fill()
        ctx.fillStyle = white ? '#9e9e9e' : '#06352a'
        ctx.beginPath()
        ctx.arc(0.77 * r, s * 0.3 * r, 0.08 * r, 0, TAU)
        ctx.fill()
      }
      break
    }
    case 'boss':
    case 'rageboss': {
      if (white) break
      const rage = e.kind === 'rageboss'
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (let i = 0; i < (rage ? 8 : 5); i++) {
        const a = 0.9 + i * (rage ? 0.8 : 1.25)
        const pulse = 0.5 + 0.4 * Math.sin(t * (rage ? 6 : 3) + i * 1.3)
        ctx.strokeStyle = rage ? `rgba(255, 82, 82, ${pulse})` : `rgba(255, 171, 64, ${pulse})`
        ctx.lineWidth = 2.4
        ctx.beginPath()
        ctx.moveTo(Math.cos(a) * 0.1 * r, Math.sin(a) * 0.1 * r)
        ctx.lineTo(Math.cos(a + 0.2) * 0.4 * r, Math.sin(a + 0.2) * 0.4 * r)
        ctx.lineTo(Math.cos(a - 0.15) * 0.6 * r, Math.sin(a - 0.15) * 0.6 * r)
        ctx.lineTo(Math.cos(a + 0.05) * 0.85 * r, Math.sin(a + 0.05) * 0.85 * r)
        ctx.stroke()
      }
      for (const s of [-1, 1]) drawGlow(ctx, 0.62 * r, s * 0.28 * r, 0.5 * r, rage ? '#ff1744' : '#ffeb3b', 0.8)
      ctx.restore()
      ctx.fillStyle = rage ? '#ffffff' : '#ffeb3b'
      for (const s of [-1, 1]) {
        ctx.beginPath()
        ctx.ellipse(0.62 * r, s * 0.28 * r, 0.12 * r, 0.07 * r, s * 0.4, 0, TAU)
        ctx.fill()
      }
      break
    }
    case 'grunt':
    case 'runner':
    case 'brute': {
      if (white) break
      const spec = e.kind === 'grunt' ? [0.82, 0.2, '#ff5252'] : e.kind === 'runner' ? [1.12, 0.16, '#ffee58'] : [0.95, 0.14, '#ff1744']
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (const s of [-1, 1]) drawGlow(ctx, (spec[0] as number) * r, s * (spec[1] as number) * r, 0.55 * r, spec[2] as string, 0.55)
      ctx.restore()
      break
    }
  }
}

const easeOutBack = (x: number): number => {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

/** Ennemis affichés derrière eux : images rémanentes du Coureur. */
export function drawEnemyTrail(ctx: CanvasRenderingContext2D, e: Enemy): void {
  if (e.kind !== 'runner' || e.age < 0.5 || e.attacking) return
  const r = visualRadius(e)
  const half = spriteHalf(r)
  const sprite = enemySprite(e.kind, r, false)
  const dx = Math.cos(e.face)
  const dy = Math.sin(e.face)
  for (let i = 1; i <= 3; i++) {
    ctx.save()
    ctx.globalAlpha = 0.24 / i
    ctx.translate(e.x - dx * 7 * i, e.y - dy * 7 * i)
    ctx.rotate(e.face)
    ctx.drawImage(sprite, -half, -half, half * 2, half * 2)
    ctx.restore()
  }
}

/** Flammes qui lèchent un monstre en feu (trois langues qui vacillent, en lumière additive). */
/** Monstre gelé : voile bleuté et éclats de glace à facettes autour de lui. */
function drawFrost(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, seed: number): void {
  ctx.fillStyle = 'rgba(129, 212, 250, 0.3)'
  ctx.beginPath()
  ctx.arc(x, y, r * 1.05, 0, Math.PI * 2)
  ctx.fill()
  for (let i = 0; i < 5; i++) {
    const a = seed * 2.4 + (i * Math.PI * 2) / 5
    const h = r * (0.45 + 0.15 * ((seed + i) % 3))
    ctx.save()
    ctx.translate(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9)
    ctx.rotate(a)
    for (const [side, color] of [[-1, '#e1f5fe'], [1, '#4fc3f7']] as const) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(h, 0)
      ctx.lineTo(h * 0.25, side * h * 0.3)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }
}

/** Stase : éclairs turquoise qui courent autour du monstre figé. */
function drawStasis(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, seed: number): void {
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  drawGlow(ctx, x, y, r * 1.9, '#64ffda', 0.4)
  ctx.strokeStyle = '#b9fff0'
  ctx.lineWidth = 1.3
  ctx.lineJoin = 'round'
  const frame = Math.floor(t * 14)
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a0 = (i * Math.PI) / 2 + hash01(frame + i * 7.7 + seed) * 1.2
    for (let k = 0; k <= 4; k++) {
      const a = a0 + k * 0.22
      const d = r * (1.1 + 0.35 * hash01(frame * 3.1 + i * 13.3 + k * 5.9 + seed))
      if (k === 0) ctx.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d)
      else ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d)
    }
  }
  ctx.stroke()
  ctx.restore()
}

function drawFlames(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, seed: number): void {
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  drawGlow(ctx, x, y - r * 0.2, r * 1.7, '#ff6d00', 0.3 + 0.08 * Math.sin(t * 12 + seed))
  for (let k = 0; k < 3; k++) {
    const phase = t * 9 + k * 2.1 + seed * 1.3
    const h = r * (1.0 + 0.45 * Math.sin(phase))
    const fx = x + (k - 1) * r * 0.55 + Math.sin(phase * 0.7) * r * 0.12
    const base = y + r * 0.1
    ctx.fillStyle = k === 1 ? '#ffd180' : '#ff9100'
    ctx.globalAlpha = 0.75
    ctx.beginPath()
    ctx.moveTo(fx - r * 0.28, base)
    ctx.quadraticCurveTo(fx - r * 0.2, base - h * 0.6, fx + Math.sin(phase * 1.4) * r * 0.1, base - h)
    ctx.quadraticCurveTo(fx + r * 0.2, base - h * 0.6, fx + r * 0.28, base)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

export function drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy, t: number): void {
  const def = ENEMIES[e.kind]
  const r = visualRadius(e)
  const half = spriteHalf(r)
  const white = e.flash > 0
  const appear = Math.min(1, e.age / 0.45)
  const grow = appear < 1 ? Math.max(0.05, easeOutBack(appear)) : 1
  const alpha = Math.min(1, e.age / 0.25)
  const ph = t * def.speed * 0.11 + e.id * 1.7

  // Ombre
  ctx.globalAlpha = alpha
  ctx.save()
  ctx.translate(e.x + 2, e.y + r - 2)
  ctx.scale(1, 0.42)
  drawGlow(ctx, 0, 0, r * 1.25 * grow, '#000000', 0.7)
  ctx.restore()

  // Aura du Colosse (plus large, plus vive et plus rapide chez le Colosse enragé)
  if (isBossKind(e.kind)) {
    const rage = e.kind === 'rageboss'
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    drawGlow(ctx, e.x, e.y, r * (rage ? 2.9 : 2.3) * grow, rage ? '#ff1744' : '#e53935', (rage ? 0.4 : 0.3) + 0.12 * Math.sin(t * (rage ? 6 : 3)))
    ctx.restore()
  }

  // Bond du Sauteur : le corps monte en arc au-dessus de son ombre
  const lift = e.jump > 0 && e.jumpDur > 0 ? Math.sin(Math.PI * (1 - e.jump / e.jumpDur)) * JUMP.height : 0
  ctx.save()
  ctx.translate(e.x, e.y - lift)
  ctx.scale(grow * (1 + lift / 70), grow * (1 + lift / 70))
  // Éclateur sur le point d'éclater : il tremble
  if (e.kind === 'splitter' && e.hp / e.maxHp < 0.35) ctx.translate((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6)
  ctx.rotate(e.face + Math.sin(ph) * (e.kind === 'splitter' ? 0 : 0.07))

  // Piétinement du Brute / respiration de l'Éclateur / coup reçu
  let sx = 1
  let sy = 1
  if (e.kind === 'brute') {
    sx = 1 + 0.05 * Math.sin(ph * 2)
    sy = 1 - 0.05 * Math.sin(ph * 2)
  } else if (e.kind === 'splitter') {
    sx = 1 + 0.07 * Math.sin(ph * 1.3)
    sy = 1 - 0.07 * Math.sin(ph * 1.3)
  }
  if (white) {
    sx *= 1.1
    sy *= 0.92
  }
  ctx.scale(sx, sy)

  drawLimbs(ctx, e, r, ph, false)
  ctx.drawImage(enemySprite(e.kind, r, false), -half, -half, half * 2, half * 2)
  drawFront(ctx, e, r, ph, t, false)
  if (white) {
    // Flash d'impact : voile blanc par-dessus, pour garder les contours et les détails visibles.
    ctx.globalAlpha = alpha * 0.7
    ctx.drawImage(enemySprite(e.kind, r, true), -half, -half, half * 2, half * 2)
  }
  ctx.restore()
  ctx.globalAlpha = 1

  if (e.burnT > 0) drawFlames(ctx, e.x, e.y, r, t, e.id)
  if ((e.chillT ?? 0) > 0) drawFrost(ctx, e.x, e.y, r, e.id)
  if ((e.stunT ?? 0) > 0) drawStasis(ctx, e.x, e.y, r, t, e.id)

  // Cible prioritaire du tir du joueur : réticule vert qui pulse autour du Cracheur
  if (e.kind === 'spitter') {
    ctx.strokeStyle = `rgba(178, 255, 89, ${0.55 + 0.3 * Math.sin(t * 8)})`
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(e.x, e.y, r + 6 + Math.sin(t * 8) * 1.5, 0, TAU)
    ctx.stroke()
  }

  if (e.hp < e.maxHp || isBossKind(e.kind)) {
    const w = Math.max(18, r * 2)
    const ratio = e.hp / e.maxHp
    drawBar(ctx, e.x - w / 2, e.y - r - 11, w, 4, ratio, ratio > 0.5 ? '#ef5350' : ratio > 0.25 ? '#ff7043' : '#ffb300')
  }
}

// ------------------------------------------------------------------ tourelles

export interface TurretLook {
  level: number
  branch: Branch
  /** Angle du canon (radians). */
  angle: number
  /** Recul du canon (1 → 0). */
  recoil: number
  /** Canon qui a tiré en dernier (double canon). */
  side: number
  /** Rebond d'amélioration (1 → 0). */
  pop: number
  /** Rang d'Overclocking (0 = aucun) : halo orange et éclairs. */
  boost?: number
  /** Secondes restantes sous une toile d'araignée. */
  web?: number
}

/** '#rrggbb' → 'rgba(r, g, b, a)'. */
function rgbaHex(hex: string, a: number): string {
  const n = parseInt(hex.slice(1, 7), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

// ---- Tourelles : socle pré-rendu + parties animées dessinées à chaque image ----

const turretBaseCache = new Map<string, HTMLCanvasElement>()

/** Hasard déterministe à partir d'un entier (éclairs, scintillements) : pas d'état, pas de Math.random à chaque image. */
export const hash01 = (n: number): number => {
  const v = Math.sin(n * 12.9898) * 43758.5453
  return v - Math.floor(v)
}

/** Carré à coins coupés (plaque blindée) de demi-côté h, chanfrein c. */
function chamfer(g: CanvasRenderingContext2D, h: number, c: number): void {
  g.beginPath()
  g.moveTo(-h + c, -h)
  g.lineTo(h - c, -h)
  g.lineTo(h, -h + c)
  g.lineTo(h, h - c)
  g.lineTo(h - c, h)
  g.lineTo(-h + c, h)
  g.lineTo(-h, h - c)
  g.lineTo(-h, -h + c)
  g.closePath()
}

function hexBolt(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  g.fillStyle = 'rgba(0, 0, 0, 0.55)'
  g.beginPath()
  for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos((i * TAU) / 6) * (r + 0.7), y + 0.5 + Math.sin((i * TAU) / 6) * (r + 0.7))
  g.fill()
  g.fillStyle = color
  g.beginPath()
  for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos((i * TAU) / 6) * r, y + Math.sin((i * TAU) / 6) * r)
  g.fill()
  g.fillStyle = 'rgba(255, 255, 255, 0.5)'
  g.fillRect(x - r * 0.3, y - r * 0.55, r * 0.6, r * 0.3)
}

/**
 * Socle d'une tourelle (statique, donc dessiné une seule fois par apparence) : plaque blindée à coins coupés,
 * biseau, évents, boulons, liserés. Chaque niveau ajoute du blindage ; les évolutions ont leur marquage.
 */
function turretBase(form: TurretForm, level: number, tier: number, accent: string): HTMLCanvasElement {
  const key = `${form}:${Math.min(level, 3)}:${tier}:${accent}`
  const cached = turretBaseCache.get(key)
  if (cached) return cached
  const size = 48
  const c = document.createElement('canvas')
  c.width = size * SC
  c.height = size * SC
  const g = c.getContext('2d')
  if (!g) return c
  g.scale(SC, SC)
  g.translate(size / 2, size / 2)
  g.lineJoin = 'round'
  const branch = form !== 'basic'
  const trim = branch ? accent : level >= 3 ? '#ffca28' : '#90a4ae'

  // Ombre portée
  g.save()
  g.translate(2, 3.5)
  g.shadowColor = 'rgba(0, 0, 0, 0.55)'
  g.shadowBlur = 5 * SC
  g.fillStyle = 'rgba(0, 0, 0, 0.3)'
  chamfer(g, 17.5, 4.5)
  g.fill()
  g.restore()

  // Cadre extérieur des niveaux de branche
  if (tier >= 1) {
    g.fillStyle = '#1c262b'
    chamfer(g, 20, 5.5)
    g.fill()
    g.strokeStyle = accent
    g.lineWidth = 1.3
    g.globalAlpha = 0.85
    chamfer(g, 19.4, 5.2)
    g.stroke()
    g.globalAlpha = 1
  }

  // Plaque principale : dégradé métallique
  const plate = g.createLinearGradient(-17, -17, 17, 17)
  plate.addColorStop(0, '#6b7c85')
  plate.addColorStop(0.45, '#40525b')
  plate.addColorStop(1, '#202c32')
  g.fillStyle = plate
  chamfer(g, 17, 4.5)
  g.fill()
  // Métal brossé + reflet diagonal, découpés dans la plaque
  g.save()
  chamfer(g, 17, 4.5)
  g.clip()
  g.strokeStyle = 'rgba(255, 255, 255, 0.035)'
  g.lineWidth = 0.5
  for (let i = -17; i < 17; i += 1.3) {
    g.beginPath()
    g.moveTo(-17, i)
    g.lineTo(17, i + 0.4)
    g.stroke()
  }
  const sheen = g.createLinearGradient(-17, -17, 17, 17)
  sheen.addColorStop(0.2, 'rgba(255, 255, 255, 0)')
  sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.1)')
  sheen.addColorStop(0.44, 'rgba(255, 255, 255, 0)')
  g.fillStyle = sheen
  g.fillRect(-17, -17, 34, 34)
  g.restore()
  // Contour sombre net
  g.strokeStyle = '#0d1418'
  g.lineWidth = 1
  chamfer(g, 17, 4.5)
  g.stroke()

  // Biseau : lumière en haut à gauche, ombre en bas à droite
  g.lineWidth = 1.4
  g.strokeStyle = 'rgba(255, 255, 255, 0.28)'
  g.beginPath()
  g.moveTo(-17, 12.5)
  g.lineTo(-17, -12.5)
  g.lineTo(-12.5, -17)
  g.lineTo(12.5, -17)
  g.stroke()
  g.strokeStyle = 'rgba(0, 0, 0, 0.5)'
  g.beginPath()
  g.moveTo(17, -12.5)
  g.lineTo(17, 12.5)
  g.lineTo(12.5, 17)
  g.lineTo(-12.5, 17)
  g.stroke()

  // Panneau intérieur creusé
  g.fillStyle = 'rgba(0, 0, 0, 0.24)'
  chamfer(g, 13.2, 3.4)
  g.fill()
  g.strokeStyle = 'rgba(255, 255, 255, 0.07)'
  g.lineWidth = 1
  chamfer(g, 13.2, 3.4)
  g.stroke()
  // Jointures de panneaux (en creux : trait sombre + trait clair décalé)
  for (const [x1, y1, x2, y2] of [[-13.2, 0, -16.6, 0], [13.2, 0, 16.6, 0], [0, -13.2, 0, -16.6], [0, 13.2, 0, 16.6]]) {
    g.strokeStyle = 'rgba(0, 0, 0, 0.45)'
    g.beginPath()
    g.moveTo(x1, y1)
    g.lineTo(x2, y2)
    g.stroke()
    g.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    g.beginPath()
    g.moveTo(x1 + 0.7, y1 + 0.7)
    g.lineTo(x2 + 0.7, y2 + 0.7)
    g.stroke()
  }

  // Évents sur les flancs
  g.fillStyle = 'rgba(0, 0, 0, 0.55)'
  for (let i = 0; i < 3; i++) {
    g.fillRect(-15.4, -5 + i * 3.6, 2.6, 1.5)
    g.fillRect(12.8, -5 + i * 3.6, 2.6, 1.5)
  }

  // Liseré : argent au niveau 2, or au niveau 3, couleur de la branche ensuite
  if (level >= 2 || branch) {
    g.strokeStyle = trim
    g.lineWidth = 1.2
    g.globalAlpha = 0.9
    chamfer(g, 15.4, 3.8)
    g.stroke()
    g.globalAlpha = 1
  }

  // Boulons d'angle
  if (level >= 2) {
    const boltColor = level >= 3 || branch ? '#ffe082' : '#cfd8dc'
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) hexBolt(g, sx * 12.4, sy * 12.4, 1.9, boltColor)
  }

  // Plaques d'angle (niveau 6 et plus de branche)
  if (tier >= 2) {
    g.fillStyle = accent
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        g.beginPath()
        g.moveTo(sx * 18.5, sy * 18.5)
        g.lineTo(sx * 18.5, sy * 10.5)
        g.lineTo(sx * 10.5, sy * 18.5)
        g.closePath()
        g.fill()
        g.fillStyle = 'rgba(0, 0, 0, 0.3)'
        g.beginPath()
        g.moveTo(sx * 18.5, sy * 18.5)
        g.lineTo(sx * 18.5, sy * 14.5)
        g.lineTo(sx * 14.5, sy * 18.5)
        g.closePath()
        g.fill()
        g.fillStyle = accent
      }
    }
  }

  // Marquages des évolutions : chevrons jaunes (minigun), bandes de danger (explosif)
  if (form === 'minigun') {
    g.strokeStyle = '#ffee58'
    g.lineWidth = 1.6
    for (let i = 0; i < 3; i++) {
      g.beginPath()
      g.moveTo(-7 + i * 5, 14.8)
      g.lineTo(-4.5 + i * 5, 12.4)
      g.lineTo(-2 + i * 5, 14.8)
      g.stroke()
    }
  } else if (form === 'explosive') {
    g.save()
    chamfer(g, 17, 4.5)
    g.clip()
    for (let i = -6; i < 6; i++) {
      g.fillStyle = i % 2 === 0 ? '#ff5722' : '#1b1b1b'
      g.beginPath()
      g.moveTo(-10 + i * 4, 17)
      g.lineTo(-6 + i * 4, 17)
      g.lineTo(-2 + i * 4, 13.6)
      g.lineTo(-6 + i * 4, 13.6)
      g.closePath()
      g.fill()
    }
    g.restore()
  }

  turretBaseCache.set(key, c)
  return c
}

/** Tube de canon : métal éclairé par le dessus, avec reflet et ombre. */
function barrelTube(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, h: number): void {
  const g = ctx.createLinearGradient(0, y - h / 2, 0, y + h / 2)
  g.addColorStop(0, '#f5f7f8')
  g.addColorStop(0.3, '#b9c4c9')
  g.addColorStop(0.7, '#6f828b')
  g.addColorStop(1, '#2d3b42')
  const rad = Math.min(h / 2, 1.6)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.roundRect(x, y - h / 2, len, h, rad)
  ctx.fill()
  ctx.strokeStyle = 'rgba(8, 14, 18, 0.75)'
  ctx.lineWidth = 0.8
  ctx.stroke()
  // Reflet spéculaire net, puis ombre propre sous le tube
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)'
  ctx.fillRect(x + 1, y - h / 2 + h * 0.18, len - 2, Math.max(0.5, h * 0.1))
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)'
  ctx.fillRect(x + 1, y + h / 2 - h * 0.25, len - 2, h * 0.15)
  // Bouche : anneau sombre au bout
  ctx.fillStyle = 'rgba(10, 16, 20, 0.55)'
  ctx.fillRect(x + len - 1.2, y - h / 2, 1.2, h)
}

/** Lueur de bouche après un tir (le canon chauffe). */
function muzzleHeat(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, heat: number, color: string): void {
  if (heat <= 0.02) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  drawGlow(ctx, x, y, r, color, Math.min(1, heat) * 0.9)
  ctx.restore()
}

/** Éclairs d'Overclocking : de petits arcs qui crépitent autour du socle, plus nombreux aux rangs 3 et 5. */
export function overclockArcs(ctx: CanvasRenderingContext2D, boost: number, time: number): void {
  const arcs = 1 + (boost >= 3 ? 1 : 0) + (boost >= 5 ? 1 : 0)
  const frame = Math.floor(time * 14)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (let i = 0; i < arcs; i++) {
    const seed = frame * 7 + i * 31
    const a0 = hash01(seed) * TAU
    const span = 0.45 + hash01(seed + 1) * 0.4
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass === 0 ? 'rgba(255, 145, 0, 0.55)' : boost >= 5 ? '#fff3b0' : '#ffe082'
      ctx.lineWidth = pass === 0 ? 3 : 1.1
      ctx.beginPath()
      for (let s = 0; s <= 5; s++) {
        const a = a0 + (span * s) / 5
        const edge = 17.6 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))
        const r = Math.min(edge, 23) + 0.8 + hash01(seed + s * 3 + 5) * 2.6
        const px = Math.cos(a) * r
        const py = Math.sin(a) * r
        if (s === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.stroke()
    }
  }
  ctx.restore()
}

/** Tourelle centrée en (cx, cy), tuile de 40 px. Sert à la partie et aux aperçus du pop-up de choix. */
export function drawTurret(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: TurretLook, time: number): void {
  const form = turretForm(t.level, t.branch)
  const accent = form === 'minigun' ? '#ffee58' : form === 'explosive' ? '#ff5722' : isTurretBranch(t.branch) ? TURRET_BRANCHES[t.branch].accent : '#80deea'
  // Niveaux de branche : 0 au niveau 4, jusqu'à 3 au niveau 7. Chaque niveau ajoute du blindage et de la lumière.
  const tier = t.branch !== 0 ? Math.min(3, Math.max(0, t.level - TURRET_SPEC_LEVEL)) : 0
  // Évolution : 0 avant le niveau 8, puis 1 à 3 (niveaux 8 à 10).
  const evo = Math.max(0, t.level - TURRET_BASE_MAX_LEVEL)
  const boost = t.boost ?? 0
  const heat = t.recoil
  ctx.save()
  ctx.translate(cx, cy)
  const pop = 1 + 0.3 * t.pop
  ctx.scale(pop, pop)

  // Halo d'Overclocking et lueur de branche (additifs, sous le socle)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  if (boost > 0) drawGlow(ctx, 0, 0, 36 + boost * 1.5, '#ff9100', 0.22 + boost * 0.03 + 0.12 * Math.sin(time * (6 + boost)))
  if (t.branch !== 0) drawGlow(ctx, 0, 0, 30 + tier * 5, accent, 0.26 + tier * 0.05 + 0.1 * Math.sin(time * (3 + tier)))
  ctx.restore()

  // Socle pré-rendu
  ctx.drawImage(turretBase(form, t.level, tier, accent), -24, -24, 48, 48)

  // Cadre lumineux des niveaux 7+ et des évolutions : il respire
  if (tier >= 3 || evo > 0) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.2
    ctx.globalAlpha = 0.14 + 0.16 * (0.5 + 0.5 * Math.sin(time * 3.2)) + evo * 0.04
    chamfer(ctx, 19.6, 5.6)
    ctx.stroke()
    ctx.lineWidth = 3.4
    ctx.globalAlpha *= 0.4
    ctx.stroke()
    ctx.restore()
  }

  // Voyants d'état : une chenille de LED le long du bord bas, plus vive juste après un tir
  for (let i = 0; i < 5; i++) {
    const on = Math.max(0, Math.sin(time * 4.2 - i * 0.9)) * 0.6 + heat * 0.7
    ctx.fillStyle = t.level >= 2 || t.branch !== 0 ? accent : '#80deea'
    ctx.globalAlpha = 0.18 + Math.min(0.82, on)
    ctx.fillRect(-9 + i * 4.5, 14.2, 2.4, 1.6)
  }
  ctx.globalAlpha = 1

  // Couronne tournante : anneau sombre, graduations qui suivent le canon, balayage de radar
  const ring = ctx.createRadialGradient(-3, -3, 2, 0, 0, 13.5)
  ring.addColorStop(0, '#78909c')
  ring.addColorStop(1, '#263238')
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
  ctx.beginPath()
  ctx.arc(1, 1.6, 14, 0, TAU)
  ctx.fill()
  ctx.fillStyle = ring
  ctx.beginPath()
  ctx.arc(0, 0, 13.4, 0, TAU)
  ctx.fill()
  ctx.strokeStyle = '#0d1418'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.lineWidth = 0.8
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)'
  ctx.beginPath()
  ctx.arc(0, 0, 12.7, Math.PI * 1.05, Math.PI * 1.7)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)'
  ctx.beginPath()
  ctx.arc(0, 0, 12.7, Math.PI * 0.05, Math.PI * 0.7)
  ctx.stroke()
  ctx.save()
  ctx.rotate(t.angle)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU
    const r0 = i % 3 === 0 ? 10.4 : 11.6
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
    ctx.lineTo(Math.cos(a) * 12.8, Math.sin(a) * 12.8)
  }
  ctx.stroke()
  ctx.restore()
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = accent
  ctx.lineWidth = 1.6
  ctx.lineCap = 'round'
  const sweep = time * 1.7
  for (let k = 0; k < 4; k++) {
    ctx.globalAlpha = 0.5 * (1 - k / 4)
    ctx.beginPath()
    ctx.arc(0, 0, 11.4, sweep - k * 0.16, sweep - k * 0.16 + 0.4)
    ctx.stroke()
  }
  ctx.restore()

  // Canons : ombre portée nette (sans flou, bon marché) pour les détacher du socle
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)'
  ctx.shadowOffsetX = 1.4 * pop
  ctx.shadowOffsetY = 2.2 * pop
  ctx.rotate(t.angle)
  if (form === 'minigun') {
    // Bloc moteur, tambour de six tubes qui tourne (plus vite juste après un tir) et bande de munitions
    const kick = t.recoil * 3
    const len = 21 + evo * 1.5
    const spin = time * 7 + t.recoil * 2.2
    ctx.fillStyle = '#2d3b42'
    ctx.fillRect(-4 - kick, -9, 10, 18)
    const motor = ctx.createLinearGradient(0, -9, 0, 9)
    motor.addColorStop(0, '#78909c')
    motor.addColorStop(1, '#263238')
    ctx.fillStyle = motor
    ctx.fillRect(-3 - kick, -8, 8, 16)
    // Bande de munitions : petites douilles dorées
    ctx.fillStyle = '#5d4a1f'
    ctx.fillRect(-8 - kick, 4, 6, 6)
    ctx.fillStyle = '#ffd54f'
    for (let i = 0; i < 3; i++) ctx.fillRect(-7.2 - kick + i * 1.8, 4.8, 1.2, 4.4)
    const tubes: Array<{ y: number; d: number }> = []
    for (let i = 0; i < 6; i++) {
      const a = spin + (i * TAU) / 6
      tubes.push({ y: Math.sin(a) * 5.6, d: Math.cos(a) })
    }
    tubes.sort((a, b) => a.d - b.d)
    for (const tube of tubes) {
      const h = 2.2 + 0.9 * (tube.d + 1) * 0.5
      barrelTube(ctx, 5 - kick, tube.y, len, h)
      ctx.fillStyle = accent
      ctx.globalAlpha = 0.55 + 0.45 * ((tube.d + 1) / 2)
      ctx.fillRect(5 + len - 3 - kick, tube.y - h / 2, 3, h)
      ctx.globalAlpha = 1
    }
    // Flou de rotation après un tir
    if (heat > 0.15) {
      ctx.globalAlpha = heat * 0.3
      ctx.fillStyle = '#eceff1'
      ctx.fillRect(5 - kick, -6.5, len, 13)
      ctx.globalAlpha = 1
    }
    ctx.fillStyle = '#37474f'
    ctx.fillRect(len - 5 - kick, -7.4, 3, 14.8)
    ctx.fillRect(5 - kick, -7.4, 2, 14.8)
    muzzleHeat(ctx, 5 + len + 2 - kick, 0, 14, heat, '#ffee58')
  } else if (form === 'explosive') {
    // Mortier massif : chambre orange incandescente, bandes de danger, gueule évasée
    const kick = t.recoil * 7
    const ext = evo * 1.4
    const glowPulse = 0.5 + 0.5 * Math.sin(time * 4)
    ctx.fillStyle = '#2b1d18'
    ctx.fillRect(-4 - kick, -8.5 - evo * 0.3, 26 + ext, 17 + evo * 0.6)
    const body = ctx.createLinearGradient(0, -7, 0, 7)
    body.addColorStop(0, '#8d6e63')
    body.addColorStop(0.5, '#5d4037')
    body.addColorStop(1, '#2b1d18')
    ctx.fillStyle = body
    ctx.fillRect(-3 - kick, -7.5 - evo * 0.3, 24 + ext, 15 + evo * 0.6)
    // Chambre incandescente
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    drawGlow(ctx, 6 - kick, 0, 11, '#ff6d00', 0.35 + 0.3 * glowPulse + heat * 0.4)
    ctx.restore()
    ctx.fillStyle = '#ff7043'
    ctx.fillRect(3 - kick, -3.2, 7, 6.4)
    ctx.fillStyle = '#ffd180'
    ctx.fillRect(4 - kick, -1.4, 5, 2.8)
    // Bandes de danger
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#ff5722' : '#1b1b1b'
      ctx.fillRect(11 + i * 2.6 - kick, -8.5 - evo * 0.3, 1.8, 17 + evo * 0.6)
    }
    barrelTube(ctx, 12 - kick, 0, 12 + ext, 9)
    // Gueule évasée
    ctx.fillStyle = '#37474f'
    ctx.beginPath()
    ctx.moveTo(22 + ext - kick, -5.4)
    ctx.lineTo(29 + ext - kick, -10)
    ctx.lineTo(29 + ext - kick, 10)
    ctx.lineTo(22 + ext - kick, 5.4)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#10171a'
    ctx.fillRect(27 + ext - kick, -8.4, 2.4, 16.8)
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.arc(26 + ext - kick, 0, 4.2, 0, TAU)
    ctx.fill()
    ctx.fillStyle = '#ffd180'
    ctx.beginPath()
    ctx.arc(26 + ext - kick, 0, 2, 0, TAU)
    ctx.fill()
    muzzleHeat(ctx, 29 + ext - kick, 0, 18, heat, '#ff6d00')
  } else if (t.branch === 1) {
    // Double canons : carénage commun, deux tubes ajourés qui reculent à tour de rôle
    ctx.fillStyle = '#2d3b42'
    ctx.beginPath()
    ctx.moveTo(-3, -9)
    ctx.lineTo(7, -8)
    ctx.lineTo(9, 0)
    ctx.lineTo(7, 8)
    ctx.lineTo(-3, 9)
    ctx.closePath()
    ctx.fill()
    const hull = ctx.createLinearGradient(0, -8, 0, 8)
    hull.addColorStop(0, '#90a4ae')
    hull.addColorStop(1, '#37474f')
    ctx.fillStyle = hull
    ctx.beginPath()
    ctx.moveTo(-2, -7.8)
    ctx.lineTo(6, -7)
    ctx.lineTo(7.6, 0)
    ctx.lineTo(6, 7)
    ctx.lineTo(-2, 7.8)
    ctx.closePath()
    ctx.fill()
    for (const s of [-1, 1]) {
      const kick = (s === t.side ? t.recoil : t.recoil * 0.25) * 4
      const len = 19 + tier * 1.5
      barrelTube(ctx, 4 - kick, s * 4.6, len, 4.2)
      // Manchon ajouré
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)'
      for (let i = 0; i < 3; i++) ctx.fillRect(9 - kick + i * 3.2, s * 4.6 - 1, 1.4, 2)
      ctx.fillStyle = '#263238'
      ctx.fillRect(4 - kick + len - 5, s * 4.6 - 3, 4, 6)
      ctx.fillStyle = accent
      ctx.fillRect(4 - kick + len - 1, s * 4.6 - 2.2, 2.6, 4.4)
      muzzleHeat(ctx, 4 - kick + len + 2, s * 4.6, 11, s === t.side ? heat : heat * 0.25, accent)
    }
    ctx.fillStyle = accent
    ctx.globalAlpha = 0.7
    ctx.fillRect(1, -0.8, 5, 1.6)
    ctx.globalAlpha = 1
  } else if (t.branch === 2) {
    // Canon lourd : tube épais, manchon de recul à vérins hydrauliques, frein de bouche à fentes
    const kick = t.recoil * 7
    const ext = tier * 1.6
    // Vérins hydrauliques : la tige coulisse avec le recul
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#263238'
      ctx.fillRect(-2, s * 7.2 - 1.6, 12, 3.2)
      ctx.fillStyle = '#cfd8dc'
      ctx.fillRect(8 - kick * 0.6, s * 7.2 - 0.8, 9 + ext * 0.5, 1.6)
    }
    ctx.fillStyle = '#263238'
    ctx.fillRect(-3 - kick, -6.5 - tier * 0.3, 27 + ext, 13 + tier * 0.6)
    barrelTube(ctx, -2 - kick, 0, 25 + ext, 11 + tier * 0.6)
    ctx.fillStyle = accent
    ctx.fillRect(6 - kick, -6.3 - tier * 0.3, 2.6, 12.6 + tier * 0.6)
    if (tier >= 2) ctx.fillRect(12 - kick, -6.3, 2, 12.6)
    if (tier >= 3) ctx.fillRect(16 - kick, -6.3, 1.6, 12.6)
    // Frein de bouche à fentes
    ctx.fillStyle = '#37474f'
    ctx.fillRect(19 + ext - kick, -8, 7, 16)
    ctx.fillStyle = '#10171a'
    for (let i = 0; i < 3; i++) ctx.fillRect(20.2 + ext - kick + i * 2, -8, 1, 16)
    ctx.fillStyle = accent
    ctx.fillRect(25.4 + ext - kick, -3, 2, 6)
    muzzleHeat(ctx, 27 + ext - kick, 0, 16, heat, '#ffb74d')
  } else {
    // Tourelle de base : tube fuselé, bloc de culasse, capteur
    const kick = t.recoil * 4
    ctx.fillStyle = '#2d3b42'
    ctx.fillRect(-4 - kick, -4.5, 9, 9)
    barrelTube(ctx, 0 - kick, 0, 19, 5.6)
    if (t.level >= 2) {
      ctx.fillStyle = '#37474f'
      ctx.fillRect(4 - kick, -4.7, 4.4, 9.4)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)'
      ctx.fillRect(4.4 - kick, -4.2, 3.6, 1)
    }
    if (t.level >= 3) {
      ctx.fillStyle = '#ffca28'
      ctx.fillRect(10 - kick, -3.1, 1.4, 6.2)
    }
    ctx.fillStyle = accent
    ctx.fillRect(15 - kick, -2.2, 3.6, 4.4)
    muzzleHeat(ctx, 19.5 - kick, 0, 11, heat, '#fff59d')
  }
  ctx.restore()

  // Dôme : sphère éclairée avec cœur lumineux qui pulse
  const dome = ctx.createRadialGradient(-2.4, -2.6, 0.8, 0, 0, 7.4)
  dome.addColorStop(0, t.branch !== 0 ? '#eceff1' : '#cfd8dc')
  dome.addColorStop(0.55, '#78909c')
  dome.addColorStop(1, '#263238')
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
  ctx.beginPath()
  ctx.arc(1.2, 2, 7.2, 0, TAU)
  ctx.fill()
  ctx.fillStyle = dome
  ctx.beginPath()
  ctx.arc(0, 0, 7, 0, TAU)
  ctx.fill()
  ctx.strokeStyle = rgbaHex(accent, 0.45)
  ctx.lineWidth = 0.9
  ctx.beginPath()
  ctx.arc(0, 0, 6.2, Math.PI * 0.1, Math.PI * 0.6)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(0, 0, 7, 0, TAU)
  ctx.stroke()
  const coreAlpha = 0.65 + 0.35 * Math.sin(time * 3.4)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  drawGlow(ctx, 0, 0, 9, accent, 0.35 + 0.25 * coreAlpha + heat * 0.3)
  ctx.restore()
  ctx.fillStyle = accent
  ctx.globalAlpha = 0.7 + 0.3 * coreAlpha
  ctx.beginPath()
  ctx.arc(0, 0, t.branch !== 0 ? 3 : 2.2, 0, TAU)
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.beginPath()
  ctx.ellipse(-2.4, -3, 1.8, 1, -0.6, 0, TAU)
  ctx.fill()

  if (boost > 0) overclockArcs(ctx, boost, time)
  if (t.web && t.web > 0) drawWeb(ctx, Math.min(1, t.web))
  ctx.restore()
}

/** Toile d'araignée posée sur une arme (repère centré sur la tuile). */
export function drawWeb(ctx: CanvasRenderingContext2D, alpha: number): void {
  ctx.save()
  ctx.globalAlpha = 0.25 + 0.65 * alpha
  ctx.fillStyle = 'rgba(210, 215, 235, 0.22)'
  ctx.fillRect(-18, -18, 36, 36)
  ctx.strokeStyle = '#f1f3ff'
  ctx.lineWidth = 1.2
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8
    ctx.moveTo(0, 0)
    ctx.lineTo(Math.cos(a) * 21, Math.sin(a) * 21)
  }
  for (const rad of [6, 12, 18]) {
    for (let i = 0; i < 8; i++) {
      const a1 = (i * Math.PI) / 4 + Math.PI / 8
      const a2 = a1 + Math.PI / 4
      const m = rad * (1 - 0.1 * Math.sin(i * 2.3))
      ctx.moveTo(Math.cos(a1) * m, Math.sin(a1) * m)
      ctx.quadraticCurveTo(Math.cos((a1 + a2) / 2) * m * 0.88, Math.sin((a1 + a2) / 2) * m * 0.88, Math.cos(a2) * m, Math.sin(a2) * m)
    }
  }
  ctx.stroke()
  ctx.restore()
}
