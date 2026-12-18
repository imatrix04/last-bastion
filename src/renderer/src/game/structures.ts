// Dessin de la mine d'or, de la Tesla et de ses arcs.
// Les parties fixes (roche, charpente, socle, bobine) sont pré-rendues une fois par niveau ;
// seules la lumière, les reflets et l'électricité sont dessinés à chaque image.
import { TILE } from './config/constants'
import { ARC_LIFE, ARC_STYLE_MAX, ARC_STYLE_OVERLOAD } from './fx'
import { TESLA_BRANCHES, TESLA_CHAIN, TESLA_PLAIN_MAX, TESLA_STASIS } from './config/teslas'
import type { Branch } from './config/turrets'
import { drawGlow, drawWeb, hash01, overclockArcs } from './sprites'
import type { Building, GameState } from './types'

const TAU = Math.PI * 2
/** Résolution des pré-rendus (comme les socles de tourelle). */
const SC = 2

// ------------------------------------------------------------------ outils

const bodyCache = new Map<string, HTMLCanvasElement>()

/** Pré-rendu mis en cache : `draw` dessine dans un repère dont l'origine est décalée de (ox, oy). */
function cached(key: string, w: number, h: number, ox: number, oy: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const hit = bodyCache.get(key)
  if (hit) return hit
  const c = document.createElement('canvas')
  c.width = w * SC
  c.height = h * SC
  const g = c.getContext('2d')
  if (g) {
    g.scale(SC, SC)
    g.translate(ox, oy)
    g.lineJoin = 'round'
    g.lineCap = 'round'
    draw(g)
  }
  bodyCache.set(key, c)
  return c
}

/** Aléa déterministe : le même niveau a toujours le même aspect. */
function seeded(seed: number): () => number {
  let s = (Math.imul(seed + 1, 2654435761) >>> 0) || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function poly(g: CanvasRenderingContext2D, pts: readonly number[]): void {
  g.beginPath()
  g.moveTo(pts[0], pts[1])
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1])
  g.closePath()
}

function fillPoly(g: CanvasRenderingContext2D, pts: readonly number[], color: string | CanvasGradient): void {
  poly(g, pts)
  g.fillStyle = color
  g.fill()
}

function oval(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string | CanvasGradient): void {
  g.fillStyle = color
  g.beginPath()
  g.ellipse(x, y, rx, ry, 0, 0, TAU)
  g.fill()
}

function line(g: CanvasRenderingContext2D, pts: readonly number[], color: string, width: number): void {
  g.strokeStyle = color
  g.lineWidth = width
  g.beginPath()
  g.moveTo(pts[0], pts[1])
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1])
  g.stroke()
}

function rivet(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  oval(g, x + 0.3, y + 0.4, r + 0.3, r + 0.3, 'rgba(0, 0, 0, 0.55)')
  oval(g, x, y, r, r, color)
  oval(g, x - r * 0.35, y - r * 0.35, r * 0.4, r * 0.4, 'rgba(255, 255, 255, 0.7)')
}

/** Poutre de bois : dégradé de cylindre, veines et nœud. `vertical` = poteau, sinon linteau. */
function timber(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, vertical: boolean): void {
  const grad = vertical ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h)
  grad.addColorStop(0, '#5a3819')
  grad.addColorStop(0.3, '#b07a42')
  grad.addColorStop(0.55, '#8a5a2e')
  grad.addColorStop(1, '#4a2d13')
  g.fillStyle = grad
  g.fillRect(x, y, w, h)
  g.strokeStyle = 'rgba(50, 28, 10, 0.45)'
  g.lineWidth = 0.45
  g.beginPath()
  if (vertical) {
    for (const k of [0.35, 0.7]) {
      g.moveTo(x + w * k, y + 1)
      g.quadraticCurveTo(x + w * k + 0.6, y + h * 0.5, x + w * k - 0.3, y + h)
    }
  } else {
    for (const k of [0.4, 0.75]) {
      g.moveTo(x + 1, y + h * k)
      g.quadraticCurveTo(x + w * 0.5, y + h * k + 0.6, x + w - 1, y + h * k - 0.2)
    }
  }
  g.stroke()
  g.strokeStyle = 'rgba(25, 14, 5, 0.85)'
  g.lineWidth = 0.8
  g.strokeRect(x, y, w, h)
}

/** Poutre d'acier : dégradé métallique, arête claire, rivets. */
function girder(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, vertical: boolean): void {
  const grad = vertical ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h)
  grad.addColorStop(0, '#cfd8dc')
  grad.addColorStop(0.35, '#8a989f')
  grad.addColorStop(1, '#37444b')
  g.fillStyle = grad
  g.fillRect(x, y, w, h)
  g.fillStyle = 'rgba(0, 0, 0, 0.3)'
  if (vertical) g.fillRect(x + w * 0.45, y, w * 0.12, h)
  else g.fillRect(x, y + h * 0.48, w, h * 0.12)
  g.strokeStyle = '#11181c'
  g.lineWidth = 0.8
  g.strokeRect(x, y, w, h)
  const n = Math.max(2, Math.floor((vertical ? h : w) / 5))
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n
    if (vertical) rivet(g, x + w / 2, y + h * k, 0.6, '#b0bec5')
    else rivet(g, x + w * k, y + h / 2, 0.6, '#b0bec5')
  }
}

/** Pépite : caillou d'or irrégulier, arête sombre et reflet. */
function nugget(g: CanvasRenderingContext2D, x: number, y: number, r: number, rnd: () => number): void {
  const pts: number[] = []
  const n = 6
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd() * 0.5
    const rr = r * (0.75 + rnd() * 0.35)
    pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8)
  }
  const grad = g.createLinearGradient(x - r, y - r, x + r, y + r)
  grad.addColorStop(0, '#fff3b0')
  grad.addColorStop(0.35, '#ffcf40')
  grad.addColorStop(1, '#8a5a06')
  fillPoly(g, pts, grad)
  g.strokeStyle = 'rgba(70, 40, 0, 0.8)'
  g.lineWidth = 0.5
  g.stroke()
  oval(g, x - r * 0.3, y - r * 0.35, r * 0.28, r * 0.18, 'rgba(255, 255, 255, 0.85)')
}

// ---------------------------------------------------------------- mine d'or

const MOUND_SX = 1.1
const MOUND_SY = 1.12
/** Position d'un point de la roche une fois la butte agrandie. */
const onRock = (x: number, y: number): [number, number] => [20 + (x - 20) * MOUND_SX, 38 + (y - 38) * MOUND_SY]

/** Filons : polylignes dans la roche. Le niveau 1 en montre un, le niveau 3 les quatre. */
const VEINS: readonly (readonly number[])[] = [
  [4.5, 26, 7.5, 22.5, 10, 23, 12.5, 19],
  [27, 9, 30, 11.5, 33, 12.5, 35.5, 17],
  [15.5, 10, 18.5, 8, 21.5, 8.5, 24, 6.5],
  [34.5, 21, 36.5, 25, 35.5, 29]
]
const veinCount = (level: number): number => (level >= 3 ? 4 : level === 2 ? 2 : 1)

/** Points qui scintillent (filons puis chargement du wagonnet), dans l'ordre où les niveaux les dévoilent. */
const MINE_SPARKS: readonly (readonly [number, number])[] = [
  onRock(10, 23), [18, 24], onRock(30, 11.5), [22, 22.6], [15.5, 25.2], onRock(18.5, 8), onRock(36.5, 25), [24.5, 24.8], [20, 21.2]
]
const sparkCount = (level: number): number => (level >= 3 ? 9 : level === 2 ? 5 : 2)

const MOUND = [1, 37.5, 1.5, 27, 4, 19, 9, 12, 15, 7, 22, 4.5, 29, 6.5, 34, 11, 37.5, 18, 39, 27, 39, 37.5]

function mineBody(level: number): HTMLCanvasElement {
  return cached(`mine:${level}`, 48, 48, 4, 4, (g) => {
    const rnd = seeded(level * 101 + 7)
    const steel = level >= 3

    // Ombre au sol, en deux couches pour un bord adouci
    oval(g, 21, 37, 23, 7, 'rgba(0, 0, 0, 0.16)')
    oval(g, 21, 36, 20, 5, 'rgba(0, 0, 0, 0.26)')

    // Butte agrandie depuis son pied, pour occuper la case comme les autres bâtiments
    g.save()
    g.translate(20, 38)
    g.scale(MOUND_SX, MOUND_SY)
    g.translate(-20, -38)

    // Butte rocheuse : lumière en haut à gauche
    const rock = g.createLinearGradient(6, 5, 36, 38)
    rock.addColorStop(0, '#a09484')
    rock.addColorStop(0.45, '#6e655a')
    rock.addColorStop(1, '#383129')
    fillPoly(g, MOUND, rock)
    g.save()
    poly(g, MOUND)
    g.clip()
    // Facettes taillées
    fillPoly(g, [4, 19, 9, 12, 15, 7, 14, 14, 8, 22], 'rgba(255, 245, 225, 0.13)')
    fillPoly(g, [15, 7, 22, 4.5, 23, 10, 14, 14], 'rgba(255, 245, 225, 0.2)')
    fillPoly(g, [22, 4.5, 29, 6.5, 27, 11, 23, 10], 'rgba(255, 245, 225, 0.08)')
    fillPoly(g, [29, 6.5, 34, 11, 37.5, 18, 31, 17, 27, 11], 'rgba(0, 0, 0, 0.18)')
    fillPoly(g, [37.5, 18, 39, 27, 39, 38, 32, 38, 31.5, 24, 31, 17], 'rgba(0, 0, 0, 0.26)')
    fillPoly(g, [1, 38, 1.5, 27, 4, 19, 8, 22, 7, 38], 'rgba(0, 0, 0, 0.08)')
    // Grain et petites fissures
    for (let i = 0; i < 40; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(0, 0, 0, 0.22)' : 'rgba(255, 240, 215, 0.16)'
      g.fillRect(2 + rnd() * 36, 5 + rnd() * 32, 0.9 + rnd() * 0.6, 0.9)
    }
    line(g, [8, 22, 14, 14, 23, 10, 27, 11, 31, 17, 31.5, 24], 'rgba(20, 14, 8, 0.45)', 0.8)
    line(g, [14.4, 14.4, 23.4, 10.4], 'rgba(255, 240, 215, 0.18)', 0.5)
    // Filons d'or
    for (let i = 0; i < veinCount(level); i++) {
      line(g, VEINS[i], '#4a3206', 2.2)
      line(g, VEINS[i], '#d9a228', 1.1)
      line(g, VEINS[i].slice(0, 4), '#fff1a8', 0.45)
      nugget(g, VEINS[i][2], VEINS[i][3], 1.5, rnd)
    }
    // Herbe sèche au pied
    g.strokeStyle = 'rgba(120, 140, 70, 0.75)'
    g.lineWidth = 0.7
    g.beginPath()
    for (let i = 0; i < 10; i++) {
      const gx = 2 + rnd() * 36
      if (gx > 9 && gx < 31) continue
      g.moveTo(gx, 38)
      g.lineTo(gx - 1 + rnd() * 2, 34.5 - rnd() * 2)
    }
    g.stroke()
    g.restore()
    // Contour et arête éclairée
    poly(g, MOUND)
    g.strokeStyle = '#1f1a15'
    g.lineWidth = 1.1
    g.stroke()
    line(g, [2, 26, 4.2, 19.2, 9.2, 12.2, 15.1, 7.3, 22, 4.9, 28.8, 6.9], 'rgba(255, 245, 225, 0.3)', 0.8)
    g.restore()

    // Galerie : profondeur suggérée par un deuxième cadre plus petit et plus sombre
    const depth = g.createRadialGradient(20, 26, 1, 20, 28, 13)
    depth.addColorStop(0, '#1e1309')
    depth.addColorStop(0.45, '#0a0604')
    depth.addColorStop(1, '#020101')
    g.fillStyle = depth
    g.fillRect(12, 19, 16, 19)
    g.fillStyle = 'rgba(0, 0, 0, 0.7)'
    g.fillRect(15.5, 23, 9, 15)
    const inner = steel ? '#2c353a' : '#2a1b0d'
    g.fillStyle = inner
    g.fillRect(15, 22.5, 1.2, 15.5)
    g.fillRect(23.8, 22.5, 1.2, 15.5)
    g.fillRect(15, 22, 10, 1.3)
    g.fillStyle = 'rgba(0, 0, 0, 0.5)'
    g.fillRect(12, 19.5, 16, 2.5)

    // Rails et traverses, qui s'élargissent vers le spectateur
    for (const [ty, half] of [[27.5, 4.6], [31.5, 5.8], [35.5, 7], [39.2, 8.1]] as const) {
      g.fillStyle = '#4a3019'
      g.fillRect(20 - half, ty, half * 2, 1.8)
      g.fillStyle = 'rgba(255, 220, 170, 0.18)'
      g.fillRect(20 - half, ty, half * 2, 0.5)
    }
    for (const s of [-1, 1]) {
      line(g, [20 + s * 3.2, 24, 20 + s * 6.4, 40.5], '#22292d', 1.5)
      line(g, [20 + s * 3.2 - 0.3, 24, 20 + s * 6.4 - 0.3, 40.5], '#c5d0d5', 0.5)
    }

    // Charpente : bois (1), bois cerclé de fer (2), acier riveté (3)
    if (steel) {
      girder(g, 9.5, 18.5, 3.5, 19.5, true)
      girder(g, 27, 18.5, 3.5, 19.5, true)
      girder(g, 7, 14.5, 26, 4.5, false)
      // Bandes de danger sur le linteau, plaque d'or au centre
      g.save()
      g.beginPath()
      g.rect(7.4, 14.9, 25.2, 1.4)
      g.clip()
      for (let i = 0; i < 14; i++) {
        fillPoly(g, [6 + i * 2, 16.3, 8 + i * 2, 16.3, 9.4 + i * 2, 14.9, 7.4 + i * 2, 14.9], i % 2 ? '#1b1b1b' : '#f9a825')
      }
      g.restore()
      const plaque = g.createLinearGradient(0, 16, 0, 19)
      plaque.addColorStop(0, '#fff3b0')
      plaque.addColorStop(0.5, '#ffc93c')
      plaque.addColorStop(1, '#8a5a06')
      g.fillStyle = '#3d2a05'
      g.fillRect(16, 15.8, 8, 3.6)
      g.fillStyle = plaque
      g.fillRect(16.4, 16.1, 7.2, 3)
      g.fillStyle = 'rgba(80, 50, 0, 0.7)'
      g.fillRect(17.6, 17.3, 4.8, 0.6)
      // Contrefiches
      line(g, [13, 24.5, 17, 19], '#5d6b73', 1.6)
      line(g, [27, 24.5, 23, 19], '#5d6b73', 1.6)
    } else {
      timber(g, 9.5, 18.5, 3.6, 19.5, true)
      timber(g, 26.9, 18.5, 3.6, 19.5, true)
      timber(g, 7, 14.8, 26, 4.4, false)
      // Bouts de rondin du linteau : cernes
      for (const ex of [7.4, 32.6]) {
        oval(g, ex, 17, 1.3, 2.1, '#c99a62')
        g.strokeStyle = 'rgba(90, 55, 20, 0.7)'
        g.lineWidth = 0.4
        g.beginPath()
        g.ellipse(ex, 17, 0.7, 1.2, 0, 0, TAU)
        g.stroke()
      }
      line(g, [13, 24, 16.5, 19.2], '#6b4320', 1.8)
      line(g, [27, 24, 23.5, 19.2], '#6b4320', 1.8)
      line(g, [13.2, 23.6, 16.5, 19.6], 'rgba(255, 220, 170, 0.3)', 0.5)
      for (const [nx, ny] of [[11.3, 20.5], [28.7, 20.5], [11.3, 35], [28.7, 35], [10, 16.8], [30, 16.8]]) rivet(g, nx, ny, 0.5, '#9e9e9e')
      if (level === 2) {
        // Cerclages de fer et équerres aux angles
        for (const px of [9.5, 26.9]) {
          for (const by of [23, 31.5]) {
            g.fillStyle = '#2f363b'
            g.fillRect(px - 0.3, by, 4.2, 1.8)
            g.fillStyle = 'rgba(255, 255, 255, 0.25)'
            g.fillRect(px - 0.3, by, 4.2, 0.5)
            rivet(g, px + 1.8, by + 0.9, 0.45, '#cfd8dc')
          }
        }
        for (const s of [-1, 1]) {
          const cx = 20 + s * 8.8
          fillPoly(g, [cx - 2.5, 14.6, cx + 2.5, 14.6, cx + 2.5, 22, cx + 0.8, 22, cx + 0.8, 19.4, cx - 2.5, 19.4], '#3a4247')
          rivet(g, cx, 16.8, 0.5, '#cfd8dc')
          rivet(g, cx + 1.6, 20.6, 0.45, '#cfd8dc')
        }
      }
    }

    // Pioche appuyée contre le poteau gauche
    line(g, [4.6, 37.5, 8.8, 25.5], '#3a230f', 1.8)
    line(g, [4.6, 37.5, 8.8, 25.5], '#a87442', 1)
    g.strokeStyle = '#3d474d'
    g.lineWidth = 1.9
    g.beginPath()
    g.moveTo(5, 24.8)
    g.quadraticCurveTo(8.8, 23, 12.5, 26.4)
    g.stroke()
    g.strokeStyle = '#cfd8dc'
    g.lineWidth = 0.6
    g.beginPath()
    g.moveTo(5.3, 24.4)
    g.quadraticCurveTo(8.8, 22.7, 12.2, 25.9)
    g.stroke()

    // Lingots empilés au pied de la butte (niveau 3)
    if (steel) {
      const bars: Array<[number, number]> = [[31, 36.5], [35.2, 36.5], [33.1, 34]]
      for (const [bx, by] of bars) {
        const top = g.createLinearGradient(0, by - 1.5, 0, by + 1.5)
        top.addColorStop(0, '#fff3b0')
        top.addColorStop(1, '#e0a81e')
        fillPoly(g, [bx - 2, by + 1.5, bx + 2, by + 1.5, bx + 1.4, by - 1.2, bx - 1.4, by - 1.2], '#9a6a0a')
        fillPoly(g, [bx - 1.4, by - 1.2, bx + 1.4, by - 1.2, bx + 1.1, by + 0.2, bx - 1.1, by + 0.2], top)
        g.strokeStyle = 'rgba(60, 35, 0, 0.8)'
        g.lineWidth = 0.4
        poly(g, [bx - 2, by + 1.5, bx + 2, by + 1.5, bx + 1.4, by - 1.2, bx - 1.4, by - 1.2])
        g.stroke()
      }
    }

    // Wagonnet chargé : roues, caisse, chargement (plus d'or à chaque niveau)
    for (const wx of [15.8, 24.2]) {
      oval(g, wx, 36.6, 2.4, 2.4, '#151a1d')
      oval(g, wx, 36.6, 1.5, 1.5, '#4f5b62')
      oval(g, wx, 36.6, 0.6, 0.6, '#cfd8dc')
    }
    const binPts = [12.4, 26.8, 27.6, 26.8, 25.8, 35.6, 14.2, 35.6]
    const bin = g.createLinearGradient(12, 0, 28, 0)
    if (level === 1) {
      bin.addColorStop(0, '#4e3117')
      bin.addColorStop(0.35, '#6e4724')
      bin.addColorStop(1, '#2e1c0c')
    } else {
      bin.addColorStop(0, '#78868d')
      bin.addColorStop(0.35, '#a4b1b7')
      bin.addColorStop(1, '#3b474d')
    }
    fillPoly(g, binPts, bin)
    g.save()
    poly(g, binPts)
    g.clip()
    if (level === 1) {
      // Planches
      for (const py of [29.6, 32.6]) line(g, [12, py, 28, py], 'rgba(40, 22, 8, 0.6)', 0.5)
    } else {
      // Nervures embouties
      for (const rx of [16.5, 20, 23.5]) {
        line(g, [rx, 27.5, rx, 35.6], 'rgba(0, 0, 0, 0.3)', 1)
        line(g, [rx - 0.6, 27.5, rx - 0.6, 35.6], 'rgba(255, 255, 255, 0.22)', 0.4)
      }
    }
    g.fillStyle = 'rgba(0, 0, 0, 0.3)'
    g.fillRect(12, 33.6, 16, 2)
    g.restore()
    poly(g, binPts)
    g.strokeStyle = '#141a1d'
    g.lineWidth = 0.8
    g.stroke()
    const rim = level >= 3 ? '#e0a81e' : level === 2 ? '#2f383d' : '#3a404a'
    g.fillStyle = rim
    g.fillRect(11.8, 26, 16.4, 1.8)
    g.fillStyle = 'rgba(255, 255, 255, 0.35)'
    g.fillRect(11.8, 26, 16.4, 0.5)
    for (const [rx, ry] of [[13.6, 28.6], [26.4, 28.6], [14.6, 34.4], [25.4, 34.4]]) rivet(g, rx, ry, 0.5, level >= 3 ? '#ffe082' : '#b0bec5')
    // Chargement : un tas de minerai, de plus en plus doré
    const heapTop = 22.6 - level * 0.9
    g.beginPath()
    g.moveTo(12.6, 26.4)
    g.quadraticCurveTo(14, heapTop + 1.2, 17, heapTop + 0.4)
    g.quadraticCurveTo(20, heapTop - 1, 23.5, heapTop + 0.6)
    g.quadraticCurveTo(26.4, heapTop + 1.4, 27.4, 26.4)
    g.closePath()
    const heap = g.createLinearGradient(0, heapTop - 1, 0, 26.4)
    heap.addColorStop(0, level >= 3 ? '#e0b040' : level === 2 ? '#a88a48' : '#96805a')
    heap.addColorStop(1, level >= 3 ? '#7a5408' : '#4a3a22')
    g.fillStyle = heap
    g.fill()
    const lumps = level === 1 ? 6 : level === 2 ? 9 : 13
    for (let i = 0; i < lumps; i++) {
      const lx = 14.5 + rnd() * 11
      const span = 1 - Math.abs(lx - 20) / 7
      const ly = 26 - rnd() * (26 - heapTop) * span
      nugget(g, lx, ly, 1.6 + rnd() * 0.8, rnd)
    }
  })
}

/** Mine d'or : butte rocheuse, galerie étayée, rails et wagonnet. Chaque niveau renforce la charpente et ajoute de l'or. */
export function drawGoldmine(ctx: CanvasRenderingContext2D, b: Building, time: number): void {
  const level = Math.max(1, Math.min(3, b.level))
  ctx.save()
  ctx.translate(b.col * TILE, b.row * TILE)
  ctx.drawImage(mineBody(level), -4, -4, 48, 48)

  // Halo doré au-dessus du chargement : la mine se repère de loin, plus vif à chaque niveau
  const shine = 0.85 + 0.15 * Math.sin(time * 2.2 + b.col * 0.9 + b.row * 0.5)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  drawGlow(ctx, 20, 24, 11 + level * 2, '#ffc107', (0.22 + level * 0.07) * shine)
  ctx.restore()

  // Lanterne accrochée au poteau droit : flamme qui vacille
  const flick = 0.82 + 0.1 * Math.sin(time * 9.3 + b.col) + 0.08 * Math.sin(time * 23.1 + b.row * 1.7)
  ctx.strokeStyle = '#1d2124'
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(30.4, 20.4)
  ctx.lineTo(33, 20.4)
  ctx.lineTo(33, 21.6)
  ctx.stroke()
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  drawGlow(ctx, 33, 24, 13, '#ffb74d', 0.32 * flick)
  ctx.restore()
  // Chapeau, verre arrondi, flamme, socle
  ctx.fillStyle = '#23292c'
  ctx.beginPath()
  ctx.moveTo(31, 22.6)
  ctx.lineTo(33, 21.2)
  ctx.lineTo(35, 22.6)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = `rgb(255, ${Math.round(180 + 40 * flick)}, 100)`
  ctx.beginPath()
  ctx.ellipse(33, 24.4, 1.6, 2, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fffde7'
  ctx.beginPath()
  ctx.ellipse(33, 24.6, 0.55, 1.1 * flick, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#23292c'
  ctx.fillRect(31.6, 26.2, 2.8, 0.9)

  // Reflets fugaces sur l'or : petite étoile à quatre branches
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  for (let i = 0; i < sparkCount(level); i++) {
    const s = Math.sin(time * 1.9 + i * 2.37 + b.col * 0.71 + b.row * 0.43)
    if (s < 0.82) continue
    const k = (s - 0.82) / 0.18
    const [sx, sy] = MINE_SPARKS[i]
    drawGlow(ctx, sx, sy, 4 * k + 1, '#ffe082', 0.6 * k)
    ctx.strokeStyle = `rgba(255, 250, 220, ${0.9 * k})`
    ctx.lineWidth = 0.6
    ctx.beginPath()
    ctx.moveTo(sx - 3 * k, sy)
    ctx.lineTo(sx + 3 * k, sy)
    ctx.moveTo(sx, sy - 3 * k)
    ctx.lineTo(sx, sy + 3 * k)
    ctx.stroke()
  }
  ctx.restore()
  ctx.restore()
}

// -------------------------------------------------------------------- Tesla

/** Couleur de la décharge par niveau : bleu glacier, bleu électrique, violet plasma. */
const TESLA_ACCENT = ['#81d4fa', '#40c4ff', '#b388ff']
const teslaAccent = (level: number, branch: Branch): string => (branch === 0 ? TESLA_ACCENT[level - 1] : TESLA_BRANCHES[branch].accent)
/** Centre du tore : les arcs partent de là (update.ts : cy - 14). */
const TORUS_Y = -14

function teslaBody(level: number, branch: Branch): HTMLCanvasElement {
  return cached(`tesla:${level}:${branch}`, 52, 56, 26, 32, (g) => {
    const accent = teslaAccent(level, branch)
    const coilTop = -8.5

    // Ombre au sol
    oval(g, 2, 15, 21, 7.5, 'rgba(0, 0, 0, 0.18)')
    oval(g, 1.5, 14, 18, 5.5, 'rgba(0, 0, 0, 0.28)')

    // Socle blindé : face avant puis dessus à coins coupés
    const front = [-17, 12.5, -12.5, 17, 12.5, 17, 17, 12.5, 17, 16.5, 12.5, 21, -12.5, 21, -17, 16.5]
    const side = g.createLinearGradient(0, 12, 0, 21)
    side.addColorStop(0, '#34424a')
    side.addColorStop(1, '#141b1f')
    fillPoly(g, front, side)
    if (level >= 2) {
      // Bandes de danger sur la face avant
      g.save()
      poly(g, front)
      g.clip()
      for (let i = -10; i < 12; i++) {
        fillPoly(g, [i * 3, 21.5, i * 3 + 1.6, 21.5, i * 3 + 5.2, 12, i * 3 + 3.6, 12], i % 2 ? '#1b1b1b' : '#f9a825')
      }
      g.fillStyle = 'rgba(0, 0, 0, 0.35)'
      g.fillRect(-18, 19, 36, 3)
      g.restore()
    } else {
      g.fillStyle = 'rgba(0, 0, 0, 0.55)'
      for (let i = 0; i < 4; i++) {
        g.fillRect(-13 + i * 2.2, 18, 1.2, 1.8)
        g.fillRect(9.2 + i * 1.4, 18, 0.8, 1.8)
      }
    }
    poly(g, front)
    g.strokeStyle = '#0b1013'
    g.lineWidth = 0.9
    g.stroke()
    // Panneau « haute tension » au centre de la face avant
    fillPoly(g, [0, 17.3, 3.1, 20.8, -3.1, 20.8], '#11171a')
    fillPoly(g, [0, 18, 2.4, 20.4, -2.4, 20.4], '#ffd54a')
    fillPoly(g, [0.4, 18.6, -0.8, 19.7, 0, 19.7, -0.4, 20.3, 0.8, 19.3, 0, 19.3], '#1b1b1b')

    const topFace = [-12.5, 1, 12.5, 1, 17, 5.5, 17, 12.5, 12.5, 17, -12.5, 17, -17, 12.5, -17, 5.5]
    const plate = g.createLinearGradient(-16, 1, 16, 17)
    plate.addColorStop(0, '#7b8c95')
    plate.addColorStop(0.45, '#4a5d66')
    plate.addColorStop(1, '#263238')
    fillPoly(g, topFace, plate)
    g.save()
    poly(g, topFace)
    g.clip()
    for (let y = 1; y < 17; y += 1.2) line(g, [-17, y, 17, y + 0.3], 'rgba(255, 255, 255, 0.04)', 0.5)
    g.restore()
    poly(g, topFace)
    g.strokeStyle = '#0d1418'
    g.lineWidth = 1
    g.stroke()
    line(g, [-16.6, 12.3, -16.6, 5.7, -12.3, 1.4, 12.3, 1.4], 'rgba(255, 255, 255, 0.3)', 0.9)
    // Cuvette sous la bobine primaire
    oval(g, 0, 9, 12.6, 5.6, 'rgba(0, 0, 0, 0.32)')
    g.strokeStyle = 'rgba(255, 255, 255, 0.1)'
    g.lineWidth = 0.6
    g.beginPath()
    g.ellipse(0, 9, 12.6, 5.6, 0, 0.15, Math.PI - 0.15)
    g.stroke()
    // Boulons d'angle
    for (const [bx, by] of [[-13.6, 14], [13.6, 14], [-13.6, 4], [13.6, 4]]) rivet(g, bx, by, 1, level >= 3 ? '#ffe082' : '#cfd8dc')

    // Condensateurs (niveau 2+) sur les angles arrière, reliés à la bobine
    if (level >= 2) {
      for (const s of [-1, 1]) {
        const cx = s * 12.6
        const top = level >= 3 ? -3.5 : -1
        line(g, [cx - s * 1.5, 6.5, cx - s * 4, 9.5, s * 6, 10], '#0c0f11', 1.4)
        oval(g, cx, 6.6, 2.8, 1.2, 'rgba(0, 0, 0, 0.5)')
        const can = g.createLinearGradient(cx - 2.6, 0, cx + 2.6, 0)
        can.addColorStop(0, '#1c2a33')
        can.addColorStop(0.35, '#6d8a99')
        can.addColorStop(1, '#16212a')
        g.fillStyle = can
        g.fillRect(cx - 2.6, top, 5.2, 6.4 - top)
        oval(g, cx, 6.4, 2.6, 1, '#16212a')
        // Bague de couleur et dessus
        g.fillStyle = level >= 3 && branch === 0 ? '#e0a81e' : accent
        g.globalAlpha = 0.85
        g.fillRect(cx - 2.6, top + 2, 5.2, 0.9)
        g.globalAlpha = 1
        oval(g, cx, top, 2.6, 1, '#9fb3bd')
        oval(g, cx, top, 1.1, 0.45, '#263238')
      }
    }

    // Bobine primaire : moitié arrière (derrière la colonne)
    const turns = level >= 2 ? 3 : 2
    const primary = (front: boolean): void => {
      for (let i = 0; i < turns; i++) {
        const rx = 7.2 + i * 2.1
        const ry = 2.9 + i * 0.85
        const a0 = front ? 0 : Math.PI
        const a1 = front ? Math.PI : TAU
        for (const [color, w, dy] of [['#5a2a0a', 1.6, 0], [level >= 3 ? '#ffd27a' : '#f0a060', 0.6, -0.45]] as const) {
          g.strokeStyle = color
          g.lineWidth = w
          g.beginPath()
          g.ellipse(0, 9 + dy, rx, ry, 0, a0, a1)
          g.stroke()
        }
      }
    }
    primary(false)

    // Isolateurs en céramique, puis la bobine secondaire (cuivre finement bobiné)
    for (const [iy, ir] of [[7.6, 5], [5.6, 4.6]] as const) {
      oval(g, 0, iy + 0.8, ir, 1.8, '#8d8576')
      oval(g, 0, iy, ir, 1.8, '#e8e0d0')
      oval(g, -1.2, iy - 0.5, ir * 0.45, 0.6, 'rgba(255, 255, 255, 0.7)')
    }
    const coil = g.createLinearGradient(-4.3, 0, 4.3, 0)
    coil.addColorStop(0, '#3f1c06')
    coil.addColorStop(0.22, '#b8641f')
    coil.addColorStop(0.38, '#ffd3a0')
    coil.addColorStop(0.55, '#d98840')
    coil.addColorStop(1, '#3f1c06')
    g.fillStyle = coil
    g.fillRect(-4.3, coilTop, 8.6, 4.5 - coilTop)
    oval(g, 0, 4.5, 4.3, 1.4, coil)
    g.save()
    g.beginPath()
    g.rect(-4.3, coilTop, 8.6, 4.5 - coilTop + 1.4)
    g.clip()
    g.strokeStyle = 'rgba(55, 22, 4, 0.6)'
    g.lineWidth = 0.4
    g.beginPath()
    for (let y = coilTop + 1; y < 5.5; y += 0.95) {
      g.moveTo(-4.3, y)
      g.quadraticCurveTo(0, y + 0.7, 4.3, y)
    }
    g.stroke()
    g.restore()
    g.strokeStyle = 'rgba(30, 12, 2, 0.8)'
    g.lineWidth = 0.6
    g.strokeRect(-4.3, coilTop, 8.6, 4.5 - coilTop)
    // Embouts isolants noirs en haut et en bas
    g.fillStyle = '#1e1e22'
    g.fillRect(-4.6, coilTop - 0.6, 9.2, 1.6)
    oval(g, 0, coilTop - 0.6, 4.6, 1.3, '#2e2e34')
    g.fillRect(-4.6, 3.6, 9.2, 1.2)

    primary(true)

    // Tige et tore d'aluminium
    const rod = g.createLinearGradient(-1, 0, 1, 0)
    rod.addColorStop(0, '#5f6d74')
    rod.addColorStop(0.5, '#e0e6e9')
    rod.addColorStop(1, '#4b575d')
    g.fillStyle = rod
    g.fillRect(-1, TORUS_Y, 2, coilTop - TORUS_Y)
    const rx = level >= 3 ? 12.2 : 11
    const ry = level >= 3 ? 5.4 : 5
    oval(g, 0.6, TORUS_Y + 1.2, rx, ry, 'rgba(0, 0, 0, 0.35)')
    const torus = g.createLinearGradient(0, TORUS_Y - ry, 0, TORUS_Y + ry)
    torus.addColorStop(0, '#f4f8fa')
    torus.addColorStop(0.35, '#b6c4cb')
    torus.addColorStop(0.62, '#6d7e87')
    torus.addColorStop(1, '#2a353b')
    oval(g, 0, TORUS_Y, rx, ry, torus)
    // Trou central : on voit l'intérieur sombre et la lèvre éclairée en dessous
    oval(g, 0, TORUS_Y - 1.1, rx * 0.4, ry * 0.32, '#1a2329')
    g.strokeStyle = 'rgba(255, 255, 255, 0.55)'
    g.lineWidth = 0.6
    g.beginPath()
    g.ellipse(0, TORUS_Y - 1.1, rx * 0.4, ry * 0.32, 0, 0.1, Math.PI - 0.1)
    g.stroke()
    // Reflets et contour
    g.strokeStyle = 'rgba(255, 255, 255, 0.75)'
    g.lineWidth = 0.8
    g.beginPath()
    g.ellipse(0, TORUS_Y, rx - 0.6, ry - 0.6, 0, Math.PI * 1.08, Math.PI * 1.55)
    g.stroke()
    oval(g, -rx * 0.55, TORUS_Y - ry * 0.45, 1.8, 0.7, 'rgba(255, 255, 255, 0.9)')
    g.strokeStyle = '#11181c'
    g.lineWidth = 0.9
    g.beginPath()
    g.ellipse(0, TORUS_Y, rx, ry, 0, 0, TAU)
    g.stroke()
    // Liseré de couleur (niveau 2+) et sphère de décharge au sommet (niveau 3)
    if (level >= 2) {
      g.strokeStyle = level >= 3 && branch === 0 ? '#ffd54a' : accent
      g.globalAlpha = 0.7
      g.lineWidth = 0.6
      g.beginPath()
      g.ellipse(0, TORUS_Y + 0.4, rx - 1.6, ry - 1.4, 0, 0.2, Math.PI - 0.2)
      g.stroke()
      g.globalAlpha = 1
    }
  })
}

/** Points d'un éclair en zigzag de (x0, y0) à (x1, y1), stables pendant une image d'animation. */
function boltPath(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, seed: number, amp: number, steps: number): void {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1
  const nx = -(y1 - y0) / len
  const ny = (x1 - x0) / len
  ctx.moveTo(x0, y0)
  for (let k = 1; k < steps; k++) {
    const j = (hash01(seed + k * 7.31) - 0.5) * amp
    ctx.lineTo(x0 + ((x1 - x0) * k) / steps + nx * j, y0 + ((y1 - y0) * k) / steps + ny * j)
  }
  ctx.lineTo(x1, y1)
}

/** Tesla : socle blindé, bobine de cuivre sur isolateurs, tore d'aluminium qui crépite (plus fort juste après une décharge). */
export function drawTesla(ctx: CanvasRenderingContext2D, b: Pick<Building, 'col' | 'row' | 'level' | 'branch' | 'recoil' | 'web' | 'boost'>, time: number): void {
  const level = Math.max(1, Math.min(3, b.level))
  /** 0 sans branche, puis 1 à 3 (niveaux 4 à 6) : la machine s'emballe. */
  const rank = b.branch === 0 ? 0 : Math.max(1, b.level - TESLA_PLAIN_MAX)
  const webbed = b.web > 0
  const accent = webbed ? '#b0bec5' : teslaAccent(level, b.branch)
  const charge = webbed ? 0.3 : 1
  const pulse = 0.5 + 0.5 * Math.sin(time * 5 + b.col + b.row)
  const flash = b.recoil
  ctx.save()
  ctx.translate(b.col * TILE + TILE / 2, b.row * TILE + TILE / 2)

  if (b.boost > 0) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    drawGlow(ctx, 0, 4, 30 + b.boost * 1.5, '#ff9100', 0.18 + b.boost * 0.03 + 0.1 * Math.sin(time * (6 + b.boost)))
    ctx.restore()
  }

  ctx.drawImage(teslaBody(level, b.branch), -26, -32, 52, 56)

  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  // La bobine rougeoie de l'intérieur, surtout pendant la décharge
  drawGlow(ctx, 0, -2, 9, accent, (0.1 + 0.08 * pulse + 0.5 * flash) * charge)
  // Voyants des condensateurs, qui clignotent en alternance
  if (level >= 2) {
    const top = level >= 3 ? -3.5 : -1
    for (const s of [-1, 1]) {
      const on = 0.5 + 0.5 * Math.sin(time * 4 + s * 1.6)
      drawGlow(ctx, s * 12.6, top, 4, accent, (0.25 + 0.5 * on + flash * 0.5) * charge)
    }
  }
  // Chenille de LED sur le bord avant du socle
  const leds = [-11, -8.4, -5.8, 5.8, 8.4, 11]
  for (let i = 0; i < leds.length; i++) {
    const on = Math.max(0, Math.sin(time * 4.5 - i * 0.8)) * 0.6 + flash * 0.8
    ctx.fillStyle = accent
    ctx.globalAlpha = (0.15 + Math.min(0.85, on)) * charge
    ctx.fillRect(leds[i] - 0.75, 14.6, 1.5, 1.1)
  }
  ctx.globalAlpha = 1
  // Halo du tore
  drawGlow(ctx, 0, TORUS_Y, 15 + flash * 12, accent, (0.22 + 0.14 * pulse + 0.6 * flash) * charge)
  ctx.restore()

  if (rank > 0) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = accent
    if (b.branch === TESLA_CHAIN) {
      // Satellites qui tournent autour du tore : un de plus par niveau
      for (let i = 0; i <= rank; i++) {
        const a = time * 2.2 + (i * TAU) / (rank + 1)
        drawGlow(ctx, Math.cos(a) * 17, TORUS_Y + Math.sin(a) * 7, 5, accent, 0.8 * charge)
        drawGlow(ctx, Math.cos(a) * 17, TORUS_Y + Math.sin(a) * 7, 2, '#ffffff', charge)
      }
    } else if (b.branch === TESLA_STASIS) {
      // Anneaux qui se dilatent au sol : un de plus par niveau
      ctx.lineWidth = 1.4
      for (let i = 0; i < rank; i++) {
        const k = (time * 0.6 + i / rank) % 1
        ctx.globalAlpha = (1 - k) * 0.75 * charge
        ctx.beginPath()
        ctx.ellipse(0, 9, 8 + k * 15, (8 + k * 15) * 0.5, 0, 0, TAU)
        ctx.stroke()
      }
    } else {
      // Cœur en fusion au sommet, de plus en plus gros
      const r = 8 + rank * 2 + 2 * Math.sin(time * 9)
      drawGlow(ctx, 0, TORUS_Y - 3, r, '#ff3d00', 0.7 * charge)
      drawGlow(ctx, 0, TORUS_Y - 3, r * 0.5, '#fff3c4', 0.9 * charge)
    }
    ctx.restore()
  }

  // Effluves : petits éclairs qui rampent depuis le tore, plus nombreux et plus longs après une décharge
  if (!webbed) {
    const rx = level >= 3 ? 12.2 : 11
    const ry = level >= 3 ? 5.4 : 5
    const frame = Math.floor(time * 16)
    const count = level + rank + 1 + (flash > 0.25 ? 3 : 0)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (let i = 0; i < count; i++) {
      const seed = frame * 13.7 + i * 31.1 + b.col * 7.3 + b.row * 3.9
      if (flash < 0.25 && hash01(seed) < 0.45) continue
      // Départ sur le bord du tore, plutôt sur la moitié haute ; direction vers l'extérieur et vers le haut
      const a = Math.PI + hash01(seed + 1) * Math.PI * 1.1 - 0.05 * Math.PI
      const x0 = Math.cos(a) * rx
      const y0 = TORUS_Y + Math.sin(a) * ry
      const len = 4 + hash01(seed + 2) * 6 + flash * 9
      const dx = Math.cos(a)
      const dy = Math.sin(a) * 0.7 - 0.35
      const dl = Math.hypot(dx, dy) || 1
      const x1 = x0 + (dx / dl) * len
      const y1 = y0 + (dy / dl) * len
      for (const [color, w] of [[accent, 2.4], ['#f4fbff', 0.8]] as const) {
        ctx.strokeStyle = color
        ctx.globalAlpha = color === accent ? 0.5 : 0.95
        ctx.lineWidth = w
        ctx.beginPath()
        boltPath(ctx, x0, y0, x1, y1, seed + 5, 3.5, 4)
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1
    // Le tore reflète sa propre lumière
    ctx.strokeStyle = accent
    ctx.globalAlpha = 0.2 + 0.5 * flash
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.ellipse(0, TORUS_Y, rx, ry, 0, 0, TAU)
    ctx.stroke()
    ctx.restore()
  }

  if (b.boost > 0) overclockArcs(ctx, b.boost, time)
  if (webbed) drawWeb(ctx, Math.min(1, b.web))
  ctx.restore()
}

/** Couleurs d'un arc selon son style (voir `zap`) : halo, trait, ramifications, impact. */
const ARC_COLORS = [
  ['#40c4ff', '#81d4fa', '#b3e5fc', '#81d4fa'],
  ['#d500f9', '#ea80fc', '#f3c4ff', '#ea80fc'],
  ['#1de9b6', '#64ffda', '#d0fff4', '#64ffda'],
  ['#ff3d00', '#ff9e40', '#ffe0b2', '#ff7043']
] as const

/** Éclairs en zigzag entre la Tesla et les ennemis touchés : halo large, trait vif, ramifications. */
export function drawArcs(ctx: CanvasRenderingContext2D, state: GameState): void {
  if (state.arcs.length === 0) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const frame = Math.floor(state.time * 30)
  for (let n = 0; n < state.arcs.length; n++) {
    const arc = state.arcs[n]
    const { pts } = arc
    const k = Math.max(0, Math.min(1, arc.life / ARC_LIFE))
    const seed = frame * 17 + n * 101
    const [halo, beam, branches, impact] = ARC_COLORS[Math.max(0, Math.min(ARC_STYLE_OVERLOAD, arc.style))]
    // Le rayon de la surcharge s'épaissit avec sa charge
    const thick = 1 + (1.4 * Math.max(0, arc.style - ARC_STYLE_OVERLOAD)) / (ARC_STYLE_MAX - ARC_STYLE_OVERLOAD)
    ctx.beginPath()
    for (let i = 2; i + 1 < pts.length; i += 2) {
      const len = Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])
      boltPath(ctx, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], seed + i * 13, 14, Math.max(4, Math.round(len / 14)))
    }
    for (const [color, w, a] of [[halo, 9, 0.18], [beam, 4, 0.5], ['#ffffff', 1.6, 1]] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = w * thick
      ctx.globalAlpha = a * k
      ctx.stroke()
    }
    // Ramifications courtes qui partent des sommets
    ctx.beginPath()
    for (let i = 2; i + 1 < pts.length; i += 2) {
      const mx = (pts[i - 2] + pts[i]) / 2
      const my = (pts[i - 1] + pts[i + 1]) / 2
      const h = hash01(seed + i * 3.3)
      const a = h * TAU
      boltPath(ctx, mx, my, mx + Math.cos(a) * (8 + h * 10), my + Math.sin(a) * (8 + h * 10), seed + i * 5.1, 5, 3)
    }
    ctx.strokeStyle = branches
    ctx.lineWidth = 0.9
    ctx.globalAlpha = 0.7 * k
    ctx.stroke()
    // Éclat au point d'impact de chaque ennemi
    ctx.globalAlpha = 1
    for (let i = 2; i + 1 < pts.length; i += 2) drawGlow(ctx, pts[i], pts[i + 1], 10 * thick, impact, 0.55 * k)
  }
  ctx.restore()
}
