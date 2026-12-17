// Fond low-poly du menu : un maillage de triangles aux teintes de la carte, éclairé autour du personnage.
// Tiré d'une suite fixe : il est identique à chaque affichage.

const W = 1600
const H = 900
const STEP = 160

const noise = (n: number): number => {
  const v = Math.sin(n * 127.1) * 43758.5453
  return v - Math.floor(v)
}

function buildMesh(): { points: string; fill: string; twinkle: number }[] {
  const cols = W / STEP + 1
  const rows = Math.ceil(H / STEP) + 1
  const pts: [number, number][] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const edge = c === 0 || c === cols - 1 || r === 0 || r === rows - 1
      const k = r * cols + c
      pts.push([c * STEP + (edge ? 0 : (noise(k) - 0.5) * STEP * 0.8), r * STEP + (edge ? 0 : (noise(k + 99) - 0.5) * STEP * 0.8)])
    }
  }
  const out: { points: string; fill: string; twinkle: number }[] = []
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c
      const quad = [a, a + 1, a + cols + 1, a + cols]
      const tris = (r + c) % 2 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]
      tris.forEach((tri, t) => {
        const p = tri.map((i) => pts[quad[i]])
        const x = (p[0][0] + p[1][0] + p[2][0]) / 3
        const y = (p[0][1] + p[1][1] + p[2][1]) / 3
        const light = Math.max(0, 1 - Math.hypot((x - W * 0.68) / 900, (y - H * 0.42) / 620))
        const seed = a * 2 + t
        out.push({
          points: p.map((q) => q.map(Math.round).join(',')).join(' '),
          fill: `hsl(${150 + noise(seed + 7) * 25} ${26 + light * 14}% ${4 + light * 11 + noise(seed) * 3.5}%)`,
          twinkle: noise(seed + 31) > 0.9 ? 1 + noise(seed + 5) * 6 : 0
        })
      })
    }
  }
  return out
}

const MESH = buildMesh()

export function Backdrop(): React.JSX.Element {
  return (
    <svg className="backdrop" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {MESH.map((t, i) => (
        <polygon key={i} points={t.points} fill={t.fill} stroke={t.fill} />
      ))}
      {MESH.map((t, i) => (t.twinkle ? <polygon key={`t${i}`} className="twinkle" points={t.points} style={{ animationDelay: `${-t.twinkle}s` }} /> : null))}
    </svg>
  )
}
