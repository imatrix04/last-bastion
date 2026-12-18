import { drawCoin } from './coin'
import { floatingText, t } from '../i18n'
import { biomeOf } from './biomes'
import { buildTarget, placementStatus } from './build'
import type { BiomeDecor, BiomeDef } from './config/config'
import { GFX } from './config/graphics'
import { BASE, BUILD_ORDER, BULLET_STYLES, COLS, HEIGHT, ROWS, TILE, WIDTH } from './config/constants'
import { drawPlayer } from './player'
import { ARC_LIFE } from './fx'
import { EVENTS, FOG } from './config/config'
import { enemyHidden, lightSources } from './events'
import { buildingAt, idx } from './grid'
import { drawTerrain } from './terrainArt'
import { drawBar, drawEnemy, drawEnemyTrail, drawGlow, drawTurret } from './sprites'
import { levelName, nextUpgrade } from './stats'
import { TURRET_PLAIN } from './config/turrets'
import type { Building, GameState } from './types'
import { drawFortress } from './fortress'
import { drawSpikes } from './spikes'
import { drawWall, wallLinks } from './walls'
import { drawArcs, drawGoldmine, drawTesla } from './structures'
import { teslaStats } from './stats'

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'

/** Fond pré-rendu d'un biome : damier, taches, décor propre au biome, couloirs d'apparition sur les bords. */
export function createBackground(scale: number, biome: BiomeDef): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(WIDTH * scale)
  canvas.height = Math.round(HEIGHT * scale)
  const g = canvas.getContext('2d')
  if (!g) return canvas
  g.scale(scale, scale)

  let seed = 1337
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      g.fillStyle = (row + col) % 2 === 0 ? biome.tileA : biome.tileB
      g.fillRect(col * TILE, row * TILE, TILE, TILE)
      // Légère variation par case
      const v = rnd() - 0.5
      g.fillStyle = v > 0 ? `rgba(255, 255, 255, ${v * 0.03})` : `rgba(0, 0, 0, ${-v * 0.05})`
      g.fillRect(col * TILE, row * TILE, TILE, TILE)
    }
  }
  // Grandes taches de teinte aux bords adoucis pour casser l'uniformité du damier
  for (let i = 0; i < 46; i++) {
    const px = rnd() * WIDTH
    const py = rnd() * HEIGHT
    const pr = 30 + rnd() * 70
    g.fillStyle = rnd() < 0.5 ? biome.patchLight : biome.patchDark
    g.beginPath()
    g.arc(px, py, pr, 0, Math.PI * 2)
    g.fill()
    g.beginPath()
    g.arc(px, py, pr * 0.6, 0, Math.PI * 2)
    g.fill()
  }
  for (let i = 0; i < 320; i++) {
    g.fillStyle = rnd() < 0.5 ? biome.speckA : biome.speckB
    g.fillRect(rnd() * WIDTH, rnd() * HEIGHT, 2, 3)
  }
  for (let i = 0; i < 70; i++) {
    const px = rnd() * WIDTH
    const py = rnd() * HEIGHT
    const rx = 1.5 + rnd() * 2.5
    const ry = 1 + rnd() * 1.5
    const rot = rnd() * 3
    g.fillStyle = 'rgba(0, 0, 0, 0.18)'
    g.beginPath()
    g.ellipse(px + 0.8, py + 1, rx, ry, rot, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = rnd() < 0.5 ? biome.pebbleA : biome.pebbleB
    g.beginPath()
    g.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = 'rgba(255, 255, 255, 0.1)'
    g.fillRect(px - rx * 0.4, py - ry * 0.5, rx * 0.6, 0.8)
  }

  drawBiomeDecor(g, biome.decor, rnd)

  // Bord de carte : c'est par là que viennent les monstres
  g.fillStyle = biome.edge
  g.fillRect(0, 0, WIDTH, TILE)
  g.fillRect(0, HEIGHT - TILE, WIDTH, TILE)
  g.fillRect(0, TILE, TILE, HEIGHT - 2 * TILE)
  g.fillRect(WIDTH - TILE, TILE, TILE, HEIGHT - 2 * TILE)
  // Les couloirs s'assombrissent vers l'extérieur, liseré à la limite de la zone jouable
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
    [0, 0, 0, TILE, 0, 0, WIDTH, TILE],
    [0, HEIGHT, 0, HEIGHT - TILE, 0, HEIGHT - TILE, WIDTH, TILE],
    [0, 0, TILE, 0, 0, 0, TILE, HEIGHT],
    [WIDTH, 0, WIDTH - TILE, 0, WIDTH - TILE, 0, TILE, HEIGHT]
  ]) {
    const lane = g.createLinearGradient(x0, y0, x1, y1)
    lane.addColorStop(0, 'rgba(0, 0, 0, 0.35)')
    lane.addColorStop(1, 'rgba(0, 0, 0, 0)')
    g.fillStyle = lane
    g.fillRect(rx, ry, rw, rh)
  }
  g.strokeStyle = 'rgba(0, 0, 0, 0.35)'
  g.lineWidth = 2
  g.strokeRect(TILE, TILE, WIDTH - 2 * TILE, HEIGHT - 2 * TILE)
  g.strokeStyle = 'rgba(255, 255, 255, 0.05)'
  g.lineWidth = 1
  g.strokeRect(TILE + 1.5, TILE + 1.5, WIDTH - 2 * TILE - 3, HEIGHT - 2 * TILE - 3)

  g.strokeStyle = 'rgba(255, 255, 255, 0.03)'
  g.lineWidth = 1
  g.beginPath()
  for (let c = 0; c <= COLS; c++) {
    g.moveTo(c * TILE + 0.5, 0)
    g.lineTo(c * TILE + 0.5, HEIGHT)
  }
  for (let r = 0; r <= ROWS; r++) {
    g.moveTo(0, r * TILE + 0.5)
    g.lineTo(WIDTH, r * TILE + 0.5)
  }
  g.stroke()

  // Vignettage : plus le biome est dur, plus il se referme sur les bords
  const vignette = g.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.45, WIDTH / 2, HEIGHT / 2, WIDTH * 0.62)
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)')
  vignette.addColorStop(1, `rgba(0, 0, 0, ${biome.vignette})`)
  g.fillStyle = vignette
  g.fillRect(0, 0, WIDTH, HEIGHT)
  if (biome.tint) {
    g.fillStyle = biome.tint
    g.fillRect(0, 0, WIDTH, HEIGHT)
  }
  return canvas
}

/** Tache douce (dégradé radial) : casse l'uniformité du sol sans bord visible. */
function softBlob(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  const grad = g.createRadialGradient(x, y, 0, x, y, r)
  grad.addColorStop(0, color)
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  g.fillStyle = grad
  g.fillRect(x - r, y - r, r * 2, r * 2)
}

/** Rocher irrégulier : ombre portée, dégradé éclairé en haut à gauche, arête claire. */
function rock(g: CanvasRenderingContext2D, rnd: () => number, x: number, y: number, s: number, light: string, base: string, dark: string): void {
  const n = 7
  const pts: Array<[number, number]> = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const r = s * (0.75 + rnd() * 0.35)
    pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r * 0.75])
  }
  const path = (dx: number, dy: number): void => {
    g.beginPath()
    pts.forEach(([px, py], i) => (i === 0 ? g.moveTo(px + dx, py + dy) : g.lineTo(px + dx, py + dy)))
    g.closePath()
  }
  path(s * 0.25, s * 0.35)
  g.fillStyle = 'rgba(0, 0, 0, 0.32)'
  g.fill()
  path(0, 0)
  const grad = g.createLinearGradient(x - s, y - s, x + s, y + s)
  grad.addColorStop(0, light)
  grad.addColorStop(0.5, base)
  grad.addColorStop(1, dark)
  g.fillStyle = grad
  g.fill()
  g.strokeStyle = 'rgba(0, 0, 0, 0.35)'
  g.lineWidth = 0.8
  g.stroke()
  g.strokeStyle = 'rgba(255, 255, 255, 0.22)'
  g.beginPath()
  g.moveTo(pts[4][0], pts[4][1])
  g.lineTo(pts[5][0], pts[5][1])
  g.lineTo(pts[6][0], pts[6][1])
  g.stroke()
}

/** Touffe d'herbe : brins courbés, du sombre (pied) au clair (pointe). */
function tuft(g: CanvasRenderingContext2D, rnd: () => number, x: number, y: number, s: number, dark: string, light: string): void {
  g.fillStyle = 'rgba(0, 0, 0, 0.18)'
  g.beginPath()
  g.ellipse(x + 1, y + 1, s * 0.7, s * 0.25, 0, 0, Math.PI * 2)
  g.fill()
  g.lineCap = 'round'
  const blades = 5 + Math.floor(rnd() * 4)
  for (let i = 0; i < blades; i++) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 1.6
    const len = s * (0.6 + rnd() * 0.6)
    const bend = (rnd() - 0.5) * s * 0.6
    g.strokeStyle = i % 2 === 0 ? dark : light
    g.lineWidth = 1.1
    g.beginPath()
    g.moveTo(x + (rnd() - 0.5) * s * 0.4, y)
    g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + bend, y + Math.sin(a) * len * 0.5, x + Math.cos(a) * len + bend, y + Math.sin(a) * len)
    g.stroke()
  }
}

/** Petite fleur à cinq pétales. */
function flower(g: CanvasRenderingContext2D, x: number, y: number, petal: string): void {
  g.fillStyle = petal
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    g.beginPath()
    g.arc(x + Math.cos(a) * 1.6, y + Math.sin(a) * 1.6, 1.3, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = '#ffd54f'
  g.beginPath()
  g.arc(x, y, 0.9, 0, Math.PI * 2)
  g.fill()
}

/** Cristal à facettes (une face claire, une sombre) avec halo. */
function crystal(g: CanvasRenderingContext2D, x: number, y: number, h: number, w: number, lean: number, light: string, dark: string, glow: string): void {
  softBlob(g, x, y - h * 0.3, h * 1.2, glow)
  g.save()
  g.translate(x, y)
  g.rotate(lean)
  g.fillStyle = 'rgba(0, 0, 0, 0.3)'
  g.beginPath()
  g.ellipse(w * 0.6, 1, w * 1.4, w * 0.45, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = light
  g.beginPath()
  g.moveTo(0, -h)
  g.lineTo(-w, -h * 0.25)
  g.lineTo(-w * 0.6, 0)
  g.lineTo(0, 0)
  g.closePath()
  g.fill()
  g.fillStyle = dark
  g.beginPath()
  g.moveTo(0, -h)
  g.lineTo(w, -h * 0.3)
  g.lineTo(w * 0.6, 0)
  g.lineTo(0, 0)
  g.closePath()
  g.fill()
  g.strokeStyle = 'rgba(255, 255, 255, 0.55)'
  g.lineWidth = 0.7
  g.beginPath()
  g.moveTo(0, -h)
  g.lineTo(0, 0)
  g.stroke()
  g.restore()
}

/** Éléments de décor qui donnent son identité à chaque biome. */
function drawBiomeDecor(g: CanvasRenderingContext2D, decor: BiomeDecor, rnd: () => number): void {
  const crack = (x: number, y: number, len: number, angle: number, color: string, width: number): Array<[number, number]> => {
    const pts: Array<[number, number]> = [[x, y]]
    for (let s = 0; s < len; s++) {
      angle += (rnd() - 0.5) * 1.1
      x += Math.cos(angle) * (8 + rnd() * 10)
      y += Math.sin(angle) * (8 + rnd() * 10)
      pts.push([x, y])
    }
    g.strokeStyle = color
    g.lineWidth = width
    g.lineJoin = 'round'
    g.lineCap = 'round'
    g.beginPath()
    pts.forEach(([px, py], i) => (i === 0 ? g.moveTo(px, py) : g.lineTo(px, py)))
    g.stroke()
    return pts
  }
  const stroke = (pts: Array<[number, number]>, color: string, width: number): void => {
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    pts.forEach(([px, py], i) => (i === 0 ? g.moveTo(px, py) : g.lineTo(px, py)))
    g.stroke()
  }
  const X = (): number => rnd() * WIDTH
  const Y = (): number => rnd() * HEIGHT

  if (decor === 'meadow') {
    // Clairières plus claires, herbe, fleurs, cailloux
    for (let i = 0; i < 14; i++) softBlob(g, X(), Y(), 50 + rnd() * 70, 'rgba(120, 170, 90, 0.08)')
    for (let i = 0; i < 140; i++) tuft(g, rnd, X(), Y(), 5 + rnd() * 4, '#2f5a2a', '#6fa552')
    for (let i = 0; i < 55; i++) {
      const fx = X()
      const fy = Y()
      const color = ['#f8bbd0', '#fff59d', '#b3e5fc', '#ffffff'][Math.floor(rnd() * 4)]
      for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) flower(g, fx + (rnd() - 0.5) * 14, fy + (rnd() - 0.5) * 10, color)
    }
    for (let i = 0; i < 18; i++) rock(g, rnd, X(), Y(), 2.5 + rnd() * 4, '#a1a59a', '#6e7468', '#3a3f36')
  } else if (decor === 'forest') {
    // Ombres de canopée, racines, fougères, champignons luisants
    for (let i = 0; i < 18; i++) softBlob(g, X(), Y(), 40 + rnd() * 50, 'rgba(0, 8, 5, 0.42)')
    for (let i = 0; i < 10; i++) softBlob(g, X(), Y(), 30 + rnd() * 30, 'rgba(180, 220, 140, 0.06)') // trouées de lumière
    for (let i = 0; i < 18; i++) {
      const pts = crack(X(), Y(), 3 + Math.floor(rnd() * 3), rnd() * Math.PI * 2, '#2a1c12', 3)
      stroke(pts, 'rgba(140, 100, 60, 0.35)', 1)
    }
    for (let i = 0; i < 90; i++) tuft(g, rnd, X(), Y(), 6 + rnd() * 5, '#1d3b23', '#3f7048')
    for (let i = 0; i < 30; i++) {
      const x = X()
      const y = Y()
      softBlob(g, x, y, 12, 'rgba(156, 230, 101, 0.3)')
      for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) {
        const mx = x + (rnd() - 0.5) * 8
        const my = y + (rnd() - 0.5) * 6
        const s = 1.5 + rnd() * 1.6
        g.fillStyle = '#e8f5d0'
        g.fillRect(mx - 0.5, my, 1, s * 1.2)
        g.fillStyle = '#9ccc65'
        g.beginPath()
        g.ellipse(mx, my, s, s * 0.7, 0, Math.PI, 0)
        g.fill()
        g.fillStyle = '#f1ffe0'
        g.fillRect(mx - s * 0.4, my - s * 0.4, 0.8, 0.8)
      }
    }
    for (let i = 0; i < 14; i++) rock(g, rnd, X(), Y(), 3 + rnd() * 5, '#5d6e5a', '#3a4638', '#161d15')
  } else if (decor === 'desert') {
    // Dunes ombrées, sol craquelé, rochers, buissons secs, ossements
    for (let i = 0; i < 12; i++) softBlob(g, X(), Y(), 60 + rnd() * 80, 'rgba(230, 190, 120, 0.07)')
    for (let i = 0; i < 60; i++) {
      const x = X()
      const y = Y()
      const r = 18 + rnd() * 40
      g.lineWidth = 2
      g.strokeStyle = 'rgba(40, 22, 6, 0.16)'
      g.beginPath()
      g.arc(x, y + 1.5, r, Math.PI * 1.15, Math.PI * 1.85)
      g.stroke()
      g.lineWidth = 1.2
      g.strokeStyle = 'rgba(245, 215, 155, 0.16)'
      g.beginPath()
      g.arc(x, y, r, Math.PI * 1.15, Math.PI * 1.85)
      g.stroke()
    }
    for (let i = 0; i < 16; i++) {
      const pts = crack(X(), Y(), 5 + Math.floor(rnd() * 5), rnd() * Math.PI * 2, 'rgba(20, 10, 0, 0.35)', 1.4)
      g.save()
      g.translate(0.8, 0.8)
      stroke(pts, 'rgba(240, 200, 140, 0.12)', 0.8)
      g.restore()
    }
    for (let i = 0; i < 22; i++) rock(g, rnd, X(), Y(), 3 + rnd() * 6, '#c9a46a', '#8f6c3c', '#4a3418')
    for (let i = 0; i < 26; i++) {
      // Buisson sec
      const x = X()
      const y = Y()
      g.strokeStyle = 'rgba(110, 80, 40, 0.8)'
      g.lineWidth = 0.8
      g.beginPath()
      for (let k = 0; k < 7; k++) {
        const a = rnd() * Math.PI * 2
        const l = 3 + rnd() * 4
        g.moveTo(x, y)
        g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
      }
      g.stroke()
    }
    for (let i = 0; i < 6; i++) {
      // Os blanchis
      const x = X()
      const y = Y()
      const a = rnd() * Math.PI
      g.save()
      g.translate(x, y)
      g.rotate(a)
      g.fillStyle = 'rgba(0, 0, 0, 0.25)'
      g.fillRect(-5, 1, 11, 2.4)
      g.fillStyle = '#ece3cf'
      g.fillRect(-5, -1, 10, 2)
      for (const ex of [-5, 5]) {
        g.beginPath()
        g.arc(ex, -1.2, 1.4, 0, Math.PI * 2)
        g.arc(ex, 1.2, 1.4, 0, Math.PI * 2)
        g.fill()
      }
      g.restore()
    }
  } else if (decor === 'volcano') {
    // Coulées refroidies, fissures de lave à cœur jaune, rochers de basalte, cendres
    for (let i = 0; i < 16; i++) softBlob(g, X(), Y(), 40 + rnd() * 60, 'rgba(0, 0, 0, 0.35)')
    for (let i = 0; i < 10; i++) softBlob(g, X(), Y(), 50 + rnd() * 60, 'rgba(255, 80, 20, 0.06)')
    for (let i = 0; i < 18; i++) {
      const x = X()
      const y = Y()
      const a = rnd() * Math.PI * 2
      const len = 6 + Math.floor(rnd() * 6)
      g.save()
      g.shadowColor = '#ff3d00'
      g.shadowBlur = 14
      const pts = crack(x, y, len, a, 'rgba(150, 30, 0, 0.8)', 4)
      g.restore()
      stroke(pts, 'rgba(255, 110, 30, 0.95)', 2)
      stroke(pts, 'rgba(255, 230, 120, 0.85)', 0.8)
    }
    for (let i = 0; i < 26; i++) rock(g, rnd, X(), Y(), 3 + rnd() * 7, '#6a5f5c', '#3a3230', '#120e0d')
    for (let i = 0; i < 200; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(200, 190, 185, 0.12)' : 'rgba(0, 0, 0, 0.2)'
      g.fillRect(X(), Y(), 1.2, 1.2)
    }
  } else {
    // Vide : nébuleuses, étoiles scintillantes, cristaux violets
    for (let i = 0; i < 10; i++) softBlob(g, X(), Y(), 60 + rnd() * 90, rnd() < 0.5 ? 'rgba(124, 77, 255, 0.08)' : 'rgba(0, 176, 255, 0.05)')
    for (let i = 0; i < 90; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(209, 196, 233, 0.55)' : 'rgba(149, 117, 205, 0.5)'
      g.fillRect(X(), Y(), 1.2, 1.2)
    }
    for (let i = 0; i < 14; i++) {
      // Étoile à quatre branches
      const x = X()
      const y = Y()
      const s = 2 + rnd() * 3
      softBlob(g, x, y, s * 2.5, 'rgba(220, 200, 255, 0.35)')
      g.strokeStyle = 'rgba(240, 230, 255, 0.8)'
      g.lineWidth = 0.7
      g.beginPath()
      g.moveTo(x - s, y)
      g.lineTo(x + s, y)
      g.moveTo(x, y - s)
      g.lineTo(x, y + s)
      g.stroke()
    }
    for (let i = 0; i < 20; i++) {
      const x = X()
      const y = Y()
      const n = 1 + Math.floor(rnd() * 3)
      for (let k = 0; k < n; k++) {
        crystal(g, x + (k - (n - 1) / 2) * 6, y + rnd() * 3, 9 + rnd() * 16, 3 + rnd() * 3, (k - (n - 1) / 2) * 0.35, 'rgba(206, 180, 255, 0.85)', 'rgba(110, 70, 200, 0.85)', 'rgba(179, 136, 255, 0.18)')
      }
    }
  }
}

/** Particules d'ambiance (pollen, spores, poussière, braises, lueurs du vide) : positions calculées à partir du temps, rien n'est stocké. */
function drawAmbient(ctx: CanvasRenderingContext2D, biome: BiomeDef, time: number): void {
  const a = biome.ambient
  ctx.save()
  ctx.fillStyle = a.color
  for (let i = 0; i < a.count; i++) {
    const h1 = Math.abs(Math.sin(i * 127.1 + 1.7) * 43758.5453) % 1
    const h2 = Math.abs(Math.sin(i * 311.7 + 9.3) * 12543.321) % 1
    const dir = a.rise ? -1 : 1
    const y = (((h2 * HEIGHT + dir * a.speed * time * (0.6 + h1 * 0.8)) % HEIGHT) + HEIGHT) % HEIGHT
    const x = h1 * WIDTH + Math.sin(time * 0.6 + i) * a.drift
    const tw = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(time * 2 + i * 1.9))
    const size = a.size * (0.7 + h2 * 0.7)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'lighter'
    drawGlow(ctx, x, y, size * 4, a.color, tw * 0.5)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = tw
    ctx.beginPath()
    ctx.arc(x, y, size, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** Annonce de l'arrivée dans un nouveau biome (en haut de l'écran, apparaît puis s'efface). */
export interface BiomeBanner {
  /** Numéro du biome (à partir de 1). */
  index: number
  biome: BiomeDef
  /** 0 → 1 sur la durée de l'annonce. */
  progress: number
}

/** Fondu entre l'ancien et le nouveau fond. */
export interface RenderExtra {
  prevBg?: CanvasImageSource | null
  /** 0 = ancien fond, 1 = nouveau fond. */
  fade?: number
  banner?: BiomeBanner | null
  alert?: LiveAlert | null
}

/** Annonce du mode live (cadeau reçu), même style que celle du biome. */
export interface LiveAlert {
  label: string
  title: string
  subtitle: string
  color: string
  /** 0 → 1 sur la durée de l'annonce. */
  progress: number
}

function drawLiveAlert(ctx: CanvasRenderingContext2D, a: LiveAlert): void {
  const p = a.progress
  const alpha = Math.min(1, p / 0.1, (1 - p) / 0.2)
  if (alpha <= 0) return
  const y = 290 + (1 - Math.min(1, p / 0.1)) * -14
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const band = ctx.createLinearGradient(0, y - 46, 0, y + 46)
  band.addColorStop(0, 'rgba(0, 0, 0, 0)')
  band.addColorStop(0.5, 'rgba(0, 0, 0, 0.62)')
  band.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = band
  ctx.fillRect(0, y - 46, WIDTH, 92)
  ctx.font = `600 13px ${FONT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
  ctx.fillText(a.label, WIDTH / 2, y - 24)
  ctx.font = `800 30px ${FONT}`
  ctx.lineWidth = 5
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
  ctx.strokeText(a.title, WIDTH / 2, y + 2)
  ctx.fillStyle = a.color
  ctx.fillText(a.title, WIDTH / 2, y + 2)
  ctx.font = `italic 600 14px ${FONT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)'
  ctx.fillText(a.subtitle, WIDTH / 2, y + 28)
  ctx.restore()
}

function drawBanner(ctx: CanvasRenderingContext2D, banner: BiomeBanner): void {
  // Entrée rapide, maintien, sortie douce
  const p = banner.progress
  const alpha = Math.min(1, p / 0.12, (1 - p) / 0.25)
  if (alpha <= 0) return
  const y = 118 + (1 - Math.min(1, p / 0.12)) * -14
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const band = ctx.createLinearGradient(0, y - 46, 0, y + 46)
  band.addColorStop(0, 'rgba(0, 0, 0, 0)')
  band.addColorStop(0.5, 'rgba(0, 0, 0, 0.62)')
  band.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = band
  ctx.fillRect(0, y - 46, WIDTH, 92)
  ctx.font = `600 13px ${FONT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
  ctx.fillText(t('biome.label', { n: banner.index }), WIDTH / 2, y - 24)
  ctx.font = `800 32px ${FONT}`
  ctx.lineWidth = 5
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
  ctx.strokeText(t(banner.biome.nameKey), WIDTH / 2, y + 2)
  ctx.fillStyle = banner.biome.accent
  ctx.fillText(t(banner.biome.nameKey), WIDTH / 2, y + 2)
  ctx.font = `italic 600 14px ${FONT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)'
  ctx.fillText(t(banner.biome.taglineKey), WIDTH / 2, y + 28)
  ctx.restore()
}

export function render(ctx: CanvasRenderingContext2D, state: GameState, bg: CanvasImageSource, extra: RenderExtra = {}): void {
  ctx.save()
  ctx.fillStyle = '#0b130e'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  if (state.shake > 0) {
    const s = state.shake * 7
    ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s)
  }
  const fade = extra.fade ?? 1
  if (fade < 1 && extra.prevBg) {
    ctx.drawImage(extra.prevBg, 0, 0, WIDTH, HEIGHT)
    ctx.globalAlpha = fade
    ctx.drawImage(bg, 0, 0, WIDTH, HEIGHT)
    ctx.globalAlpha = 1
  } else {
    ctx.drawImage(bg, 0, 0, WIDTH, HEIGHT)
  }

  drawTerrain(ctx, state)
  drawDecals(ctx, state)
  drawGates(ctx, state)
  const trampled = new Set<number>()
  for (const e of state.enemies) trampled.add(idx(Math.floor(e.x / TILE), Math.floor(e.y / TILE)))
  for (const b of state.grid) if (b && b.kind === 'spikes') drawBuilding(ctx, b, state.time, 0, trampled.has(idx(b.col, b.row)))
  drawBase(ctx, state)
  for (const b of state.grid) if (b && b.kind !== 'spikes' && b.kind !== 'turret' && b.kind !== 'tesla') drawBuilding(ctx, b, state.time, b.kind === 'barricade' ? wallLinks(state, b.col, b.row) : 0)
  // Tourelles en dernier : leur canon dépasse de la case et doit passer au-dessus des murs voisins
  for (const b of state.grid) if (b && (b.kind === 'turret' || b.kind === 'tesla')) drawBuilding(ctx, b, state.time)
  drawGhosts(ctx, state)
  if (GFX.trails) for (const e of state.enemies) if (!enemyHidden(state, e)) drawEnemyTrail(ctx, e)
  for (const e of state.enemies) if (!enemyHidden(state, e)) drawEnemy(ctx, e, state.time)
  drawEnemyLabels(ctx, state)
  for (const p of state.players) drawPlayer(ctx, p, state.time)
  drawGhostLabels(ctx, state)
  drawBullets(ctx, state)
  drawWebShots(ctx, state)
  drawArcs(ctx, state)
  drawFx(ctx, state)
  drawEvent(ctx, state)
  drawFlares(ctx, state)
  if (GFX.ambient) drawAmbient(ctx, biomeOf(state.wave), state.time)
  if (extra.banner) drawBanner(ctx, extra.banner)
  drawEventBanner(ctx, state)
  if (extra.alert) drawLiveAlert(ctx, extra.alert)
  ctx.restore()
}

/** Fusées éclairantes, dessinées par-dessus la brume : halo, limite de la zone, bâton qui crache des étincelles. */
function drawFlares(ctx: CanvasRenderingContext2D, state: GameState): void {
  for (const f of state.flares) {
    // Apparition rapide, extinction sur la dernière seconde et demie.
    const k = Math.min(1, (f.dur - f.t) / 0.25, f.t / 1.5)
    if (k <= 0) continue
    const flick = 1 + 0.12 * Math.sin(state.time * 23 + f.x) + 0.08 * Math.sin(state.time * 41 + f.y)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const glow = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r)
    glow.addColorStop(0, `rgba(255, 190, 150, ${0.3 * k * flick})`)
    glow.addColorStop(0.3, `rgba(255, 90, 80, ${0.12 * k})`)
    glow.addColorStop(1, 'rgba(255, 60, 60, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2)
    ctx.restore()

    ctx.save()
    ctx.globalAlpha = k
    ctx.strokeStyle = 'rgba(255, 138, 128, 0.45)'
    ctx.lineWidth = 2
    ctx.setLineDash([10, 12])
    ctx.lineDashOffset = -state.time * 14
    ctx.beginPath()
    ctx.arc(f.x, f.y, f.r * 0.85, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = '#b71c1c'
    ctx.fillRect(f.x - 3, f.y - 2, 6, 12)
    for (let i = 0; i < 8; i++) {
      const u = (state.time * 1.6 + i / 8) % 1
      const a = i * 2.4 + f.x
      ctx.fillStyle = i % 2 ? '#fff59d' : '#ff8a65'
      ctx.fillRect(f.x + Math.cos(a) * u * 14, f.y - 6 - u * 26 + Math.sin(a) * u * 6, 2.5, 2.5)
    }
    ctx.fillStyle = '#fffde7'
    ctx.beginPath()
    ctx.arc(f.x, f.y - 4, 4.5 * flick, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

// ------------------------------------------------------------ événements aléatoires

/** Calque de brume, à demi-résolution (la brume est floue : inutile de la dessiner en pleine taille). */
let fogLayer: HTMLCanvasElement | null = null
const FOG_SCALE = 0.5

/** Effets visuels de l'événement en cours : voile de couleur, puis l'ambiance propre à chaque événement. */
function drawEvent(ctx: CanvasRenderingContext2D, state: GameState): void {
  const kind = state.eventShown
  const level = state.eventLevel
  if (!kind || level <= 0.01) return
  const def = EVENTS.list[kind]

  ctx.fillStyle = def.tint
  ctx.globalAlpha = level
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.globalAlpha = 1

  if (kind === 'fog') drawFog(ctx, state, level)
  else if (kind === 'bloodmoon') drawBloodMoon(ctx, state, level)
  else if (kind === 'storm') drawStorm(ctx, state, level)
  else if (kind === 'blizzard') drawBlizzard(ctx, state, level)
  else if (kind === 'goldrush') drawGoldRush(ctx, state, level)
}

/** Nombre d'éléments d'ambiance (gouttes, flocons...), réduit avec la qualité graphique. */
const ambientCount = (n: number): number => Math.round(GFX.quality === 'high' ? n : GFX.quality === 'medium' ? n * 0.6 : n * 0.3)

/** Reste toujours positif, même pour une position qui recule. */
const wrap = (v: number, size: number): number => ((v % size) + size) % size

/** Bords de l'écran colorés (« r, g, b »). */
function drawVignette(ctx: CanvasRenderingContext2D, rgb: string, alpha: number): void {
  const v = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.42, WIDTH / 2, HEIGHT / 2, WIDTH * 0.6)
  v.addColorStop(0, `rgba(${rgb}, 0)`)
  v.addColorStop(1, `rgba(${rgb}, ${alpha})`)
  ctx.fillStyle = v
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
}

/** Lune de sang : bords rouges qui battent lentement, braises qui montent. */
function drawBloodMoon(ctx: CanvasRenderingContext2D, state: GameState, level: number): void {
  ctx.save()
  ctx.globalAlpha = level
  drawVignette(ctx, '140, 0, 15', 0.5 + 0.1 * Math.sin(state.time * 1.6))
  ctx.fillStyle = '#ff5252'
  for (let i = 0; i < ambientCount(50); i++) {
    const x = wrap(i * 197.3 + Math.sin(state.time * 0.7 + i) * 25, WIDTH)
    const y = HEIGHT - wrap(i * 131.7 + state.time * (18 + (i % 5) * 7), HEIGHT)
    ctx.globalAlpha = level * (0.3 + 0.3 * Math.sin(state.time * 2 + i * 1.9))
    ctx.fillRect(x, y, 2 + (i % 3), 2 + (i % 3))
  }
  ctx.restore()
}

/** Orage : pluie oblique, et flash léger à chaque éclair. */
function drawStorm(ctx: CanvasRenderingContext2D, state: GameState, level: number): void {
  ctx.save()
  ctx.globalAlpha = level * 0.35
  ctx.strokeStyle = '#b3d4f0'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  for (let i = 0; i < ambientCount(180); i++) {
    const fall = 620 + (i % 7) * 50
    const x = wrap(i * 173.9 - state.time * fall * 0.25, WIDTH + 40) - 20
    const y = wrap(i * 97.3 + state.time * fall, HEIGHT + 40) - 20
    ctx.moveTo(x, y)
    ctx.lineTo(x - 4.5, y + 18)
  }
  ctx.stroke()
  // Les arcs partis du haut de l'écran sont des éclairs, les autres viennent des Tesla.
  let flash = 0
  for (const a of state.arcs) if (a.pts[1] < 0) flash = Math.max(flash, a.life / ARC_LIFE)
  if (flash > 0) {
    ctx.globalAlpha = level * flash * 0.12
    ctx.fillStyle = '#e1f5fe'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
  }
  ctx.restore()
}

/** Blizzard : neige poussée par le vent, givre sur les bords de l'écran. */
function drawBlizzard(ctx: CanvasRenderingContext2D, state: GameState, level: number): void {
  ctx.save()
  ctx.globalAlpha = level
  drawVignette(ctx, '225, 242, 255', 0.5)
  ctx.globalAlpha = level * 0.75
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  for (let i = 0; i < ambientCount(220); i++) {
    const wind = 160 + (i % 9) * 30
    const r = 1 + (i % 4) * 0.6
    const x = wrap(i * 211.7 + state.time * wind, WIDTH + 20) - 10
    const y = wrap(i * 89.1 + state.time * wind * 0.45 + Math.sin(state.time * 1.5 + i) * 12, HEIGHT + 20) - 10
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, Math.PI * 2)
  }
  ctx.fill()
  ctx.restore()
}

/** Ruée vers l'or : bords dorés et paillettes qui scintillent. */
function drawGoldRush(ctx: CanvasRenderingContext2D, state: GameState, level: number): void {
  ctx.save()
  ctx.globalAlpha = level
  drawVignette(ctx, '255, 180, 30', 0.28)
  ctx.fillStyle = '#ffe082'
  for (let i = 0; i < ambientCount(60); i++) {
    const twinkle = Math.sin(state.time * 2.2 + i * 2.3)
    if (twinkle <= 0) continue
    const x = wrap(i * 223.1, WIDTH)
    const y = wrap(i * 149.3 + state.time * (10 + (i % 4) * 5), HEIGHT)
    const r = twinkle * (3 + (i % 3))
    ctx.globalAlpha = level * twinkle * 0.8
    ctx.fillRect(x - r, y - 0.6, r * 2, 1.2)
    ctx.fillRect(x - 0.6, y - r, 1.2, r * 2)
  }
  ctx.restore()
}

/** Brouillard : brume qui ne laisse voir que les zones éclairées, volutes qui dérivent. */
function drawFog(ctx: CanvasRenderingContext2D, state: GameState, level: number): void {
  if (!fogLayer) {
    fogLayer = document.createElement('canvas')
    fogLayer.width = Math.round(WIDTH * FOG_SCALE)
    fogLayer.height = Math.round(HEIGHT * FOG_SCALE)
  }
  const g = fogLayer.getContext('2d')
  if (!g) return
  g.setTransform(FOG_SCALE, 0, 0, FOG_SCALE, 0, 0)
  g.globalCompositeOperation = 'source-over'
  g.clearRect(0, 0, WIDTH, HEIGHT)
  g.fillStyle = `rgba(${FOG.rgb}, 0.9)`
  g.fillRect(0, 0, WIDTH, HEIGHT)
  // Zones éclairées : on perce la brume autour des joueurs, des tourelles et de la forteresse
  g.globalCompositeOperation = 'destination-out'
  for (const l of lightSources(state)) {
    const flicker = 1 + 0.03 * Math.sin(state.time * 3 + l.x * 0.05)
    const r = l.r * flicker
    const hole = g.createRadialGradient(l.x, l.y, r * 0.25, l.x, l.y, r)
    hole.addColorStop(0, 'rgba(0, 0, 0, 1)')
    hole.addColorStop(0.6, 'rgba(0, 0, 0, 0.85)')
    hole.addColorStop(1, 'rgba(0, 0, 0, 0)')
    g.fillStyle = hole
    g.beginPath()
    g.arc(l.x, l.y, r, 0, Math.PI * 2)
    g.fill()
  }
  g.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = level
  ctx.drawImage(fogLayer, 0, 0, WIDTH, HEIGHT)

  // Volutes de brume qui dérivent, par-dessus tout (y compris les zones éclairées, très légèrement)
  for (let i = 0; i < 7; i++) {
    const x = ((i * 263 + state.time * (7 + i * 2.5)) % (WIDTH + 400)) - 200
    const y = 90 + i * 95 + Math.sin(state.time * 0.3 + i * 1.7) * 30
    const wisp = ctx.createRadialGradient(x, y, 0, x, y, 170)
    wisp.addColorStop(0, `rgba(${FOG.rgb}, 0.16)`)
    wisp.addColorStop(1, `rgba(${FOG.rgb}, 0)`)
    ctx.fillStyle = wisp
    ctx.fillRect(x - 170, y - 170, 340, 340)
  }
  ctx.globalAlpha = 1
}

/** Annonce de l'événement (sous celle du biome) : apparaît puis s'efface. */
function drawEventBanner(ctx: CanvasRenderingContext2D, state: GameState): void {
  if (!state.event) return
  const p = state.eventAge / EVENTS.bannerSeconds
  const alpha = Math.min(1, p / 0.12, (1 - p) / 0.25)
  if (alpha <= 0) return
  const def = EVENTS.list[state.event]
  const y = 200
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const band = ctx.createLinearGradient(0, y - 40, 0, y + 40)
  band.addColorStop(0, 'rgba(0, 0, 0, 0)')
  band.addColorStop(0.5, 'rgba(0, 0, 0, 0.62)')
  band.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = band
  ctx.fillRect(0, y - 40, WIDTH, 80)
  ctx.font = `600 13px ${FONT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
  ctx.fillText(t('event.label'), WIDTH / 2, y - 22)
  ctx.font = `800 28px ${FONT}`
  ctx.lineWidth = 5
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
  ctx.strokeText(t(def.nameKey), WIDTH / 2, y + 2)
  ctx.fillStyle = def.accent
  ctx.fillText(t(def.nameKey), WIDTH / 2, y + 2)
  ctx.font = `italic 600 13px ${FONT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)'
  ctx.fillText(t(def.taglineKey), WIDTH / 2, y + 26)
  ctx.restore()
}

// --------------------------------------------------------------------- éléments

function drawGates(ctx: CanvasRenderingContext2D, state: GameState): void {
  const pulse = 0.5 + 0.5 * Math.sin(state.time * 5)
  const alpha = state.phase === 'prep' ? 0.55 + 0.35 * pulse : 0.25
  for (const g of state.gates) {
    let dx = 1
    let dy = 0
    if (g.y < TILE) {
      dx = 0
      dy = 1
    } else if (g.y > HEIGHT - TILE) {
      dx = 0
      dy = -1
    } else if (g.x > WIDTH - TILE) {
      dx = -1
    }
    ctx.save()
    ctx.translate(g.x, g.y)
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 80)
    glow.addColorStop(0, `rgba(255, 80, 60, ${alpha * 0.6})`)
    glow.addColorStop(1, 'rgba(255, 80, 60, 0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(0, 0, 80, 0, Math.PI * 2)
    ctx.fill()
    ctx.rotate(Math.atan2(dy, dx))
    ctx.strokeStyle = `rgba(255, 130, 110, ${alpha})`
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const slide = (state.time * 28) % 16
    for (let i = 0; i < 3; i++) {
      const ox = 6 + i * 16 + slide
      ctx.beginPath()
      ctx.moveTo(ox - 6, -9)
      ctx.lineTo(ox, 0)
      ctx.lineTo(ox - 6, 9)
      ctx.stroke()
    }
    ctx.restore()
  }
}

function drawBase(ctx: CanvasRenderingContext2D, state: GameState): void {
  const x = BASE.col * TILE
  const y = BASE.row * TILE
  const w = BASE.cols * TILE
  const ratio = state.baseHp / BASE.maxHp
  drawFortress(ctx, state)
  drawBar(ctx, x + 8, y - 16, w - 16, 7, ratio, ratio > 0.5 ? '#66bb6a' : ratio > 0.25 ? '#ffa726' : '#ef5350')
}

function drawBuilding(ctx: CanvasRenderingContext2D, b: Building, time: number, links = 0, active = false): void {
  const x = b.col * TILE
  const y = b.row * TILE
  const popped = b.kind !== 'turret' && b.pop > 0
  if (popped) {
    const sc = 1 + 0.3 * b.pop
    ctx.save()
    ctx.translate(x + TILE / 2, y + TILE / 2)
    ctx.scale(sc, sc)
    ctx.translate(-(x + TILE / 2), -(y + TILE / 2))
  }
  switch (b.kind) {
    case 'barricade': {
      drawWall(ctx, b, links, time)
      if (b.targeting === 1) {
        // Porte : battant en bois arrondi serti de fer, avec poignée
        const dx = x + 8
        const dw = TILE - 16
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
        ctx.beginPath()
        ctx.moveTo(dx - 2, y + TILE - 3)
        ctx.lineTo(dx - 2, y + 17)
        ctx.arc(x + TILE / 2, y + 17, dw / 2 + 2, Math.PI, 0)
        ctx.lineTo(dx + dw + 2, y + TILE - 3)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = '#6d4520'
        ctx.beginPath()
        ctx.moveTo(dx, y + TILE - 4)
        ctx.lineTo(dx, y + 17)
        ctx.arc(x + TILE / 2, y + 17, dw / 2, Math.PI, 0)
        ctx.lineTo(dx + dw, y + TILE - 4)
        ctx.closePath()
        ctx.fill()
        ctx.strokeStyle = '#2e1c0e'
        ctx.lineWidth = 1.2
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(x + TILE / 2, y + 7)
        ctx.lineTo(x + TILE / 2, y + TILE - 4)
        for (const ry of [18, 29]) {
          ctx.moveTo(dx, y + ry)
          ctx.lineTo(dx + dw, y + ry)
        }
        ctx.stroke()
        ctx.fillStyle = '#ffd54a'
        ctx.beginPath()
        ctx.arc(x + TILE / 2 + 4, y + 24, 1.8, 0, Math.PI * 2)
        ctx.fill()
      }
      break
    }
    case 'turret': {
      drawTurret(ctx, x + TILE / 2, y + TILE / 2, b, time)
      break
    }
    case 'spikes': {
      drawSpikes(ctx, b, active, time)
      break
    }
    case 'goldmine': {
      drawGoldmine(ctx, b, time)
      break
    }
    case 'tesla': {
      drawTesla(ctx, b, time)
      break
    }
  }
  if (popped) ctx.restore()

  // Mode de ciblage « proche de la forteresse » : petit losange orange en haut à droite de la tourelle
  if ((b.kind === 'turret' || b.kind === 'tesla') && b.targeting === 1) {
    ctx.fillStyle = '#ff9800'
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(x + TILE - 6, y + 1)
    ctx.lineTo(x + TILE - 1, y + 6)
    ctx.lineTo(x + TILE - 6, y + 11)
    ctx.lineTo(x + TILE - 11, y + 6)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  if (b.hp < b.maxHp) {
    const ratio = b.hp / b.maxHp
    drawBar(ctx, x + 4, y - 5, TILE - 8, 4, ratio, ratio > 0.5 ? '#9ccc65' : ratio > 0.25 ? '#ffb74d' : '#e57373')
  }
}

function drawGhosts(ctx: CanvasRenderingContext2D, state: GameState): void {
  for (const p of state.players) {
    const { col, row } = buildTarget(p)
    if (col < 0 || row < 0 || col >= COLS || row >= ROWS) continue
    const status = placementStatus(state, p, col, row)
    const rgb =
      status === 'ok'
        ? '90, 220, 130'
        : status === 'repair'
          ? '100, 180, 255'
          : status === 'upgrade'
            ? '255, 213, 74'
            : status === 'poor'
              ? '255, 175, 70'
              : status === 'occupied'
                ? '220, 220, 220'
                : '255, 90, 90'
    const x = col * TILE
    const y = row * TILE
    ctx.fillStyle = `rgba(${rgb}, 0.25)`
    ctx.fillRect(x, y, TILE, TILE)
    ctx.strokeStyle = `rgba(${rgb}, 0.95)`
    ctx.lineWidth = 2
    ctx.setLineDash([6, 4])
    ctx.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2)
    ctx.setLineDash([])
    ctx.fillStyle = p.look.color
    ctx.fillRect(x + 1, y + 1, 9, 4)

    const kind = BUILD_ORDER[p.selected]
    if ((kind === 'turret' || kind === 'tesla') && status === 'ok') {
      ctx.strokeStyle = 'rgba(128, 222, 234, 0.45)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(x + TILE / 2, y + TILE / 2, kind === 'turret' ? TURRET_PLAIN[0].stats.range : teslaStats(1, 0).range, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
}

/** Étiquette du bâtiment visé (nom, amélioration possible), dessinée par-dessus les joueurs. */
/** Mode live : le pseudo du spectateur reste au-dessus de « son » monstre. */
function drawEnemyLabels(ctx: CanvasRenderingContext2D, state: GameState): void {
  ctx.font = `bold 12px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)'
  ctx.fillStyle = '#ff80ab'
  for (const e of state.enemies) {
    if (!e.label || enemyHidden(state, e)) continue
    ctx.strokeText(e.label, e.x, e.y - e.radius - 14)
    ctx.fillText(e.label, e.x, e.y - e.radius - 14)
  }
}

function drawGhostLabels(ctx: CanvasRenderingContext2D, state: GameState): void {
  ctx.font = `bold 12px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)'
  for (const p of state.players) {
    const { col, row } = buildTarget(p)
    const target = buildingAt(state, col, row)
    if (!target) continue
    const next = nextUpgrade(target, p.unlocks)
    let text = levelName(target)
    if (target.repairCd > 0) text += `  🔧 ${Math.ceil(target.repairCd)} s`
    let color = '#e0e0e0'
    if (target.owner !== p.id) {
      // Le bâtiment d'un autre joueur : on peut le réparer, pas l'améliorer ni le démolir.
      text += `  · ${t('player.n', { n: target.owner + 1 })}`
      color = '#b0bec5'
    } else if (next && next.locked) {
      text += `  🔒 ${next.label}`
      color = '#ce93d8'
    } else if (next) {
      text += `  ▲ ${next.label} · ${next.cost}${next.mode === 'choice' ? '+' : ''}`
      color = p.gold >= next.cost ? '#ffe082' : '#ffab91'
    } else {
      text += `  · ${t('level.max')}`
    }
    const lx = col * TILE + TILE / 2
    const ly = Math.max(10, row * TILE - 14)
    ctx.strokeText(text, lx, ly)
    ctx.fillStyle = color
    ctx.fillText(text, lx, ly)
  }
}

function drawDecals(ctx: CanvasRenderingContext2D, state: GameState): void {
  for (const d of state.decals) {
    const a = Math.min(1, d.life / 2.5) * 0.5
    ctx.globalAlpha = a
    ctx.fillStyle = d.color
    const rr = (i: number): number => {
      const v = Math.sin(d.seed + i * 12.9898) * 43758.5453
      return v - Math.floor(v)
    }
    ctx.beginPath()
    ctx.ellipse(d.x, d.y, d.size * 0.8, d.size * 0.65, rr(0) * 3, 0, Math.PI * 2)
    ctx.fill()
    for (let i = 1; i <= 5; i++) {
      const ang = rr(i) * Math.PI * 2
      const dist = d.size * (0.7 + rr(i + 7) * 0.9)
      ctx.beginPath()
      ctx.arc(d.x + Math.cos(ang) * dist, d.y + Math.sin(ang) * dist, d.size * (0.12 + rr(i + 3) * 0.2), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = a * 0.5
    ctx.fillStyle = '#000000'
    ctx.beginPath()
    ctx.ellipse(d.x, d.y, d.size * 0.4, d.size * 0.3, rr(0) * 3, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

/** Toiles d'araignée en vol : un fil tendu depuis l'araignée et un flocon blanc qui tourne. */
function drawWebShots(ctx: CanvasRenderingContext2D, state: GameState): void {
  for (const w of state.webs) {
    const k = Math.min(1, w.t / w.dur)
    const px = w.x + (w.tx - w.x) * k
    const py = w.y + (w.ty - w.y) * k - Math.sin(k * Math.PI) * 14
    if (w.acid) {
      // Goutte d'acide : larme orientée dans le sens du vol, liquide luminescent, bulles, gouttelettes qui tombent.
      const k2 = Math.min(1, (w.t + 0.03) / w.dur)
      const nx = w.x + (w.tx - w.x) * k2
      const ny = w.y + (w.ty - w.y) * k2 - Math.sin(k2 * Math.PI) * 14
      const a = Math.atan2(ny - py, nx - px)
      ctx.save()
      ctx.translate(px, py)
      ctx.globalCompositeOperation = 'lighter'
      drawGlow(ctx, 0, 0, 18, '#b2ff59', 0.55)
      for (let i = 1; i <= 3; i++) {
        drawGlow(ctx, -Math.cos(a) * i * 5, -Math.sin(a) * i * 5 + i * 1.2, 5 - i, '#c6ff00', 0.5 / i)
      }
      ctx.globalCompositeOperation = 'source-over'
      ctx.rotate(a)
      const g = ctx.createRadialGradient(-1, -1.5, 0.5, 0, 0, 6)
      g.addColorStop(0, '#f4ff81')
      g.addColorStop(0.5, '#76ff03')
      g.addColorStop(1, '#33691e')
      ctx.fillStyle = g
      ctx.strokeStyle = 'rgba(20, 50, 5, 0.85)'
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.moveTo(-9, 0)
      ctx.quadraticCurveTo(-3, -5, 1.5, -4.6)
      ctx.arc(1.5, 0, 4.6, -Math.PI / 2, Math.PI / 2)
      ctx.quadraticCurveTo(-3, 5, -9, 0)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = 'rgba(255, 255, 230, 0.8)'
      const bub = (w.t * 9) % 1
      ctx.beginPath()
      ctx.arc(-2 + bub * 3, 1.5 - bub, 0.9, 0, Math.PI * 2)
      ctx.arc(0.5, -0.6 + bub, 0.6, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.beginPath()
      ctx.ellipse(2, -2.2, 1.6, 0.8, -0.3, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      continue
    }
    ctx.strokeStyle = 'rgba(240, 242, 255, 0.7)'
    ctx.lineWidth = 1.3
    ctx.beginPath()
    ctx.moveTo(w.x, w.y)
    ctx.lineTo(px, py)
    ctx.stroke()
    ctx.save()
    ctx.translate(px, py)
    ctx.rotate(w.t * 14)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4
      ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8)
      ctx.lineTo(-Math.cos(a) * 8, -Math.sin(a) * 8)
    }
    ctx.stroke()
    ctx.restore()
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    drawGlow(ctx, px, py, 14, '#e8eaf6', 0.55)
    ctx.restore()
  }
}

/** Traînée effilée derrière un projectile (repère du projectile : x vers l'avant). */
function streak(ctx: CanvasRenderingContext2D, len: number, w: number, color: string, alpha: number): void {
  const g = ctx.createLinearGradient(-len, 0, 0, 0)
  g.addColorStop(0, 'rgba(0, 0, 0, 0)')
  g.addColorStop(1, color)
  ctx.globalAlpha = alpha
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(-len, 0)
  ctx.quadraticCurveTo(-len * 0.4, -w, 0, -w)
  ctx.arc(0, 0, w, -Math.PI / 2, Math.PI / 2)
  ctx.quadraticCurveTo(-len * 0.4, w, -len, 0)
  ctx.fill()
  ctx.globalAlpha = 1
}

/** Obus en métal (ogive) : corps dégradé, ceinture colorée, pointe. */
function shell(ctx: CanvasRenderingContext2D, len: number, h: number, body: [string, string, string], band: string): void {
  const g = ctx.createLinearGradient(0, -h, 0, h)
  g.addColorStop(0, body[0])
  g.addColorStop(0.45, body[1])
  g.addColorStop(1, body[2])
  ctx.fillStyle = g
  ctx.strokeStyle = 'rgba(10, 8, 6, 0.85)'
  ctx.lineWidth = 0.9
  ctx.beginPath()
  ctx.moveTo(-len * 0.5, -h)
  ctx.lineTo(len * 0.1, -h)
  ctx.quadraticCurveTo(len * 0.5, -h, len * 0.55, 0)
  ctx.quadraticCurveTo(len * 0.5, h, len * 0.1, h)
  ctx.lineTo(-len * 0.5, h)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = band
  ctx.fillRect(-len * 0.32, -h, len * 0.14, h * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.fillRect(-len * 0.45, -h * 0.62, len * 0.6, h * 0.25)
}

/**
 * Projectiles, un dessin par style :
 * 0 trait d'énergie du joueur · 1 traceur cyan · 2 obus lourd · 3 balle traçante de minigun
 * 4 roquette explosive · 5 boule de feu (Balles enflammées).
 */
function drawBullets(ctx: CanvasRenderingContext2D, state: GameState): void {
  const t = state.time
  for (const b of state.bullets) {
    const st = BULLET_STYLES[b.style] ?? BULLET_STYLES[0]
    const r = st.radius
    const ang = Math.atan2(b.vy, b.vx)
    const speed = Math.hypot(b.vx, b.vy)
    const seed = (b.x * 0.37 + b.y * 0.11) | 0
    ctx.save()
    ctx.translate(b.x, b.y)
    ctx.rotate(ang)
    switch (b.style) {
      case 2: {
        // Obus lourd : ogive en laiton, culot chauffé à blanc, sillage de fumée chaude
        ctx.globalCompositeOperation = 'lighter'
        streak(ctx, speed * 0.06, r * 0.75, '#ff9e40', 0.45)
        drawGlow(ctx, -r * 0.9, 0, r * 2.4, '#ff8f00', 0.55)
        ctx.globalCompositeOperation = 'source-over'
        shell(ctx, r * 2.6, r * 0.62, ['#fff3c4', '#e0a640', '#6b4a12'], '#b0bec5')
        break
      }
      case 4: {
        // Roquette : corps sombre, bande de danger, ailerons, flamme de propulsion qui vacille
        const flick = 0.75 + 0.25 * Math.sin(t * 60 + seed)
        ctx.globalCompositeOperation = 'lighter'
        streak(ctx, speed * 0.08, r * 0.6, '#ff6d00', 0.5)
        const fl = r * 2.2 * flick
        const fg = ctx.createLinearGradient(-r * 1.2 - fl, 0, -r * 1.2, 0)
        fg.addColorStop(0, 'rgba(255, 87, 34, 0)')
        fg.addColorStop(0.6, 'rgba(255, 171, 64, 0.9)')
        fg.addColorStop(1, '#fffde7')
        ctx.fillStyle = fg
        ctx.beginPath()
        ctx.moveTo(-r * 1.2, -r * 0.45)
        ctx.quadraticCurveTo(-r * 1.2 - fl * 0.5, -r * 0.35, -r * 1.2 - fl, 0)
        ctx.quadraticCurveTo(-r * 1.2 - fl * 0.5, r * 0.35, -r * 1.2, r * 0.45)
        ctx.fill()
        drawGlow(ctx, -r * 1.3, 0, r * 2.6, '#ff5722', 0.6 * flick)
        ctx.globalCompositeOperation = 'source-over'
        ctx.fillStyle = '#263238'
        for (const s of [-1, 1]) {
          ctx.beginPath()
          ctx.moveTo(-r * 0.6, s * r * 0.4)
          ctx.lineTo(-r * 1.25, s * r * 0.95)
          ctx.lineTo(-r * 1.2, s * r * 0.3)
          ctx.closePath()
          ctx.fill()
        }
        shell(ctx, r * 2.4, r * 0.48, ['#90a4ae', '#455a64', '#1c262b'], '#ff5722')
        ctx.fillStyle = '#ffd180'
        ctx.beginPath()
        ctx.arc(r * 1.32, 0, r * 0.12, 0, Math.PI * 2)
        ctx.fill()
        break
      }
      case 3: {
        // Balle traçante : trait fin et long, tête blanche
        ctx.globalCompositeOperation = 'lighter'
        streak(ctx, speed * 0.05, r * 0.55, '#ffee58', 0.85)
        drawGlow(ctx, 0, 0, r * 3, '#ffd54f', 0.5)
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.ellipse(0, 0, r * 1.2, r * 0.45, 0, 0, Math.PI * 2)
        ctx.fill()
        break
      }
      case 5: {
        // Boule de feu : cœur blanc, flammes qui ondulent vers l'arrière, braises
        ctx.globalCompositeOperation = 'lighter'
        drawGlow(ctx, 0, 0, r * 4, '#ff6d00', 0.55)
        for (let k = 0; k < 3; k++) {
          const ph = t * 30 + k * 2.1 + seed
          const len = r * (2.6 + 0.8 * Math.sin(ph)) * (1 - k * 0.2)
          const off = Math.sin(ph * 0.7) * r * 0.35
          ctx.fillStyle = k === 0 ? 'rgba(255, 87, 34, 0.75)' : k === 1 ? 'rgba(255, 145, 0, 0.8)' : 'rgba(255, 213, 79, 0.85)'
          ctx.beginPath()
          ctx.moveTo(0, -r * (1 - k * 0.22))
          ctx.quadraticCurveTo(-len * 0.5, -r * 0.8 + off, -len, off)
          ctx.quadraticCurveTo(-len * 0.5, r * 0.8 + off, 0, r * (1 - k * 0.22))
          ctx.arc(0, 0, r * (1 - k * 0.22), Math.PI / 2, -Math.PI / 2, true)
          ctx.fill()
        }
        for (let k = 0; k < 3; k++) {
          const ph = (t * 4 + k * 0.33 + seed * 0.1) % 1
          ctx.fillStyle = `rgba(255, 224, 130, ${1 - ph})`
          ctx.fillRect(-r * (1.5 + ph * 3), Math.sin(seed + k * 2.4) * r * (0.6 + ph), 1.4, 1.4)
        }
        ctx.globalCompositeOperation = 'source-over'
        ctx.fillStyle = '#fffde7'
        ctx.beginPath()
        ctx.arc(r * 0.1, 0, r * 0.45, 0, Math.PI * 2)
        ctx.fill()
        break
      }
      default: {
        // 0 : trait d'énergie du joueur · 1 : traceur de tourelle. Capsule allongée, cœur blanc, sillage effilé.
        const player = b.style === 0
        ctx.globalCompositeOperation = 'lighter'
        streak(ctx, speed * (player ? 0.06 : 0.05), r * 0.9, st.color, 0.6)
        drawGlow(ctx, 0, 0, r * 3.6, st.color, 0.5)
        ctx.fillStyle = st.color
        ctx.beginPath()
        ctx.ellipse(0, 0, r * 1.7, r * 0.85, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalCompositeOperation = 'source-over'
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'
        ctx.beginPath()
        ctx.ellipse(r * 0.25, 0, r * 1.05, r * 0.42, 0, 0, Math.PI * 2)
        ctx.fill()
        if (player) {
          // Anneaux d'énergie qui glissent le long du tir
          ctx.globalCompositeOperation = 'lighter'
          ctx.strokeStyle = st.color
          ctx.lineWidth = 1
          for (let k = 0; k < 2; k++) {
            const ph = (t * 6 + k * 0.5 + seed * 0.13) % 1
            ctx.globalAlpha = 1 - ph
            ctx.beginPath()
            ctx.ellipse(-r * (0.5 + ph * 3), 0, r * 0.35, r * (0.9 + ph * 0.6), 0, 0, Math.PI * 2)
            ctx.stroke()
          }
          ctx.globalAlpha = 1
        }
      }
    }
    ctx.restore()
  }
}

/** Hasard déterministe (forme des boules de feu, stable d'une image à l'autre). */
const hash = (n: number): number => {
  const v = Math.sin(n * 78.233 + 12.9898) * 43758.5453
  return v - Math.floor(v)
}

/** Couleurs du feu, du plus chaud au plus froid. */
const FIRE = ['#fffde7', '#ffe082', '#ffb300', '#ff6d00', '#d84315', '#7f1d00']

/**
 * Boules de feu : éclair blanc, boules de flamme qui gonflent et se refroidissent (blanc → jaune → orange → rouge),
 * puis fumée sombre qui monte et s'étale.
 */
function drawBlasts(ctx: CanvasRenderingContext2D, state: GameState): void {
  for (const b of state.blasts) {
    const k = 1 - b.life / b.maxLife
    const grow = 1 - Math.pow(1 - Math.min(1, k * 1.6), 3)
    const puffs = 7
    // Fumée (normale) : elle prend le relais du feu
    const smokeA = Math.min(1, k * 2.2) * Math.pow(1 - k, 0.8) * 0.75
    if (smokeA > 0.01) {
      for (let i = 0; i < puffs; i++) {
        const a = hash(b.seed + i) * Math.PI * 2
        const d = (0.25 + hash(b.seed + i * 3) * 0.55) * b.r * (0.4 + grow * 0.9)
        const s = b.r * (0.55 + hash(b.seed + i * 7) * 0.4) * (0.7 + k * 0.9)
        drawGlow(ctx, b.x + Math.cos(a) * d, b.y + Math.sin(a) * d - k * b.r * 0.6, s * 1.5, '#2b221c', smokeA)
      }
    }
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    // Éclair initial
    if (k < 0.18) drawGlow(ctx, b.x, b.y, b.r * (2.2 + k * 6), '#fff8e1', 1 - k / 0.18)
    // Halo chaud sur le sol
    drawGlow(ctx, b.x, b.y, b.r * 2.6 * (0.6 + grow * 0.5), '#ff6d00', 0.5 * Math.pow(1 - k, 2))
    // Boules de flamme
    const heat = Math.pow(1 - k, 1.4)
    for (let i = 0; i < puffs; i++) {
      const a = hash(b.seed + i) * Math.PI * 2
      const d = (0.2 + hash(b.seed + i * 3) * 0.5) * b.r * grow
      const s = b.r * (0.5 + hash(b.seed + i * 7) * 0.35) * (0.5 + grow * 0.7)
      const ci = Math.min(FIRE.length - 1, Math.floor(k * 4 + hash(b.seed + i * 11) * 1.5))
      const x = b.x + Math.cos(a) * d
      const y = b.y + Math.sin(a) * d - k * b.r * 0.4
      drawGlow(ctx, x, y, s * 1.6, FIRE[ci + 1] ?? FIRE[ci], heat * 0.9)
      drawGlow(ctx, x, y, s * 0.9, FIRE[ci], heat * 0.85)
    }
    // Cœur incandescent
    drawGlow(ctx, b.x, b.y - k * b.r * 0.3, b.r * 0.8 * (1 - k * 0.5), '#ffffff', Math.pow(1 - k, 3) * 0.9)
    ctx.restore()
  }
}

function drawFx(ctx: CanvasRenderingContext2D, state: GameState): void {
  drawBlasts(ctx, state)

  // Ondes de choc : anneau coloré, lueur épaisse derrière, liseré blanc à l'avant
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const r of state.rings) {
    const k = 1 - r.life / r.maxLife
    const radius = r.maxR * (1 - Math.pow(1 - k, 3))
    ctx.strokeStyle = r.color
    ctx.globalAlpha = (1 - k) * 0.25
    ctx.lineWidth = 4 + 10 * (1 - k)
    ctx.beginPath()
    ctx.arc(r.x, r.y, Math.max(0, radius - 3), 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = (1 - k) * 0.8
    ctx.lineWidth = 1 + 4 * (1 - k)
    ctx.beginPath()
    ctx.arc(r.x, r.y, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = (1 - k) * 0.6
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(r.x, r.y, radius + 1, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()

  // Éclats et fumées
  for (const p of state.particles) {
    if (p.shape === 1 || p.shape === 3) continue
    const k = Math.max(0, p.life / p.maxLife)
    if (p.shape === 2) {
      // Fumée : volute douce qui s'étale en se dissipant
      ctx.globalAlpha = 1
      drawGlow(ctx, p.x, p.y, p.size * (1 + (1 - k) * 1.4), p.color, 0.6 * k)
    } else {
      ctx.globalAlpha = k
      ctx.fillStyle = p.color
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)
    }
  }

  // Étincelles et lueurs (additif)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  for (const p of state.particles) {
    if (p.shape !== 1 && p.shape !== 3) continue
    const k = Math.max(0, p.life / p.maxLife)
    if (p.shape === 3) {
      drawGlow(ctx, p.x, p.y, p.size * (0.6 + 0.6 * k), p.color, k)
    } else {
      ctx.globalAlpha = k
      ctx.strokeStyle = p.color
      ctx.lineWidth = p.size * 1.8
      ctx.beginPath()
      ctx.moveTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05)
      ctx.lineTo(p.x, p.y)
      ctx.stroke()
      // Cœur blanc de l'étincelle
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = Math.max(0.6, p.size * 0.5)
      ctx.beginPath()
      ctx.moveTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025)
      ctx.lineTo(p.x, p.y)
      ctx.stroke()
    }
  }
  ctx.restore()
  ctx.globalAlpha = 1

  ctx.font = `bold 15px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)'
  for (const t of state.texts) {
    ctx.globalAlpha = Math.min(1, t.life * 2)
    const label = floatingText(t.text)
    ctx.strokeText(label, t.x, t.y)
    ctx.fillStyle = t.color
    ctx.fillText(label, t.x, t.y)
    // Un gain d'or (« +N » doré) est suivi de la petite pièce.
    if (t.color === '#ffd54a' && label.startsWith('+')) drawCoin(ctx, t.x + ctx.measureText(label).width / 2 + 9, t.y, 6.5)
  }
  ctx.globalAlpha = 1
}
