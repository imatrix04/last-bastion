// La pièce d'or low-poly : des facettes en aplats, partagées entre le HUD (SVG) et le canvas.
// Repère centré, rayon 10 ; la lumière vient d'en haut à gauche.

export interface Facet {
  points: [number, number][]
  color: string
}

const octagon = (r: number): [number, number][] =>
  Array.from({ length: 8 }, (_, i) => {
    const a = (Math.PI / 4) * i + Math.PI / 8
    return [+(Math.cos(a) * r).toFixed(2), +(Math.sin(a) * r).toFixed(2)]
  })

const outer = octagon(10)
const inner = octagon(6.6)

// Une teinte par pan du biseau, dans l'ordre des sommets : bas-droit, bas, bas-gauche, gauche, haut-gauche, haut, haut-droit, droit.
const BEVEL = ['#8a5a0a', '#a86f10', '#c98d18', '#f2bb33', '#fff0ad', '#ffe072', '#e0a824', '#a86f10']

export const COIN_FACETS: Facet[] = [
  ...BEVEL.map((color, i): Facet => ({ points: [outer[i], outer[(i + 1) % 8], inner[(i + 1) % 8], inner[i]], color })),
  // Face, coupée en deux par la diagonale.
  { points: [inner[1], inner[2], inner[3], inner[4], inner[5]], color: '#ffd04a' },
  { points: [inner[5], inner[6], inner[7], inner[0], inner[1]], color: '#eeae26' },
  // Cristal frappé au centre (celui de la forteresse).
  { points: [[0, -4.6], [0, 0], [-3.2, 0]], color: '#fff6c8' },
  { points: [[0, -4.6], [3.2, 0], [0, 0]], color: '#ffe27a' },
  { points: [[-3.2, 0], [0, 0], [0, 4.6]], color: '#c78a14' },
  { points: [[0, 0], [3.2, 0], [0, 4.6]], color: '#96620c' }
]

export const COIN_OUTLINE = octagon(10.6)

function path(ctx: CanvasRenderingContext2D, points: [number, number][]): void {
  ctx.beginPath()
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
}

/** Dessine la pièce centrée en (x, y) avec le rayon `r`. */
export function drawCoin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(r / 10, r / 10)
  path(ctx, COIN_OUTLINE)
  ctx.fillStyle = '#3d2604'
  ctx.fill()
  for (const f of COIN_FACETS) {
    path(ctx, f.points)
    ctx.fillStyle = f.color
    ctx.fill()
  }
  ctx.restore()
}
