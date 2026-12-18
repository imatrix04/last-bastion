// La carte des compétences : une toile low-poly qu'on parcourt à la souris, la forteresse au centre
// et une branche par spécialité qui part dans sa direction.
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { PERKS, UNLOCKS, type PerkDef, type PerkId, type UnlockDef, type UnlockId } from '../game/config/progress'
import { useT, t } from '../i18n'
import { useStore } from '../store'
import { HudIcon, type HudIconName } from './HudIcons'
import { PERK_ICONS, UNLOCK_ICONS } from './icons'

export type Sel = { kind: 'unlock'; id: UnlockId } | { kind: 'perk'; id: PerkId }
export type BranchId = 'turret' | 'ability' | 'soldier' | 'goldmine' | 'spikes' | 'barricade'

type Point = readonly [x: number, y: number]

interface Branch {
  title: string
  /** Ce qu'on a d'office au départ de la branche (ou rien). */
  note?: string
  icon: HudIconName
  color: string
  at: Point
}

/** Positions en pixels de la toile, (0, 0) = la forteresse. */
const BRANCHES: Record<BranchId, Branch> = {
  turret: { title: 'skills.branch.turret', note: 'skills.base.turret', icon: 'turret', color: '#4dd0e1', at: [0, -250] },
  ability: { title: 'skills.branch.ability', icon: 'arsenal', color: '#ff8a50', at: [560, 260] },
  soldier: { title: 'skills.branch.soldier', icon: 'solo', color: '#f06292', at: [0, 260] },
  goldmine: { title: 'skills.branch.goldmine', icon: 'goldmine', color: '#ffca28', at: [-500, 260] },
  spikes: { title: 'skills.branch.spikes', note: 'skills.base.spikes', icon: 'spikes', color: '#b0bec5', at: [-470, 0] },
  barricade: { title: 'skills.branch.barricade', note: 'skills.base.barricade', icon: 'barricade', color: '#d9a066', at: [-340, -230] }
}
const BRANCH_IDS = Object.keys(BRANCHES) as BranchId[]

const UNLOCK_POS: Record<UnlockId, Point> = {
  double: [-260, -450],
  heavy: [-87, -465],
  minigun: [-260, -645],
  explosive: [-87, -660],
  tesla: [260, -450],
  teslaChain: [87, -660],
  teslaStasis: [260, -680],
  teslaOverload: [433, -660],
  goldmine: [-660, 390],
  spikeStone: [-670, 0],
  spikeReinforced: [-870, 0],
  stone: [-500, -360],
  bronze: [-660, -470],
  reinforced: [-820, -580]
}

const PERK_POS: Record<PerkId, Point> = {
  turrets: [87, -465],
  spikes: [-660, -145],
  overclock: [800, 110],
  fireBullets: [600, 470],
  frostWave: [770, 440],
  repairKit: [920, 360],
  flare: [970, 230],
  speed: [-430, 450],
  fireRate: [-260, 510],
  range: [-90, 560],
  damage: [90, 560],
  precision: [260, 510],
  bulletSpeed: [430, 450]
}

/** Chaque amélioration est rangée avec sa famille. */
const perkBranch = (def: PerkDef): BranchId =>
  def.id === 'turrets' ? 'turret' : def.id === 'spikes' ? 'spikes' : def.group === 'soldier' ? 'soldier' : 'ability'

const WORLD = { x0: -1500, y0: -1100, x1: 1600, y1: 1100 }
const ZOOM = { min: 0.35, max: 1.6 }
/** Largeur (en em de l'écran) occupée par la fiche à droite : un nœud choisi ne doit pas rester dessous. */
const PANEL_EM = 23

// ------------------------------------------------------------------- fond low-poly

const noise = (n: number): number => {
  const v = Math.sin(n * 127.1) * 43758.5453
  return v - Math.floor(v)
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** Maillage de triangles : chaque « territoire » prend un peu la teinte de sa branche. */
function buildMesh(): { points: string; fill: string }[] {
  const step = 150
  const cols = Math.ceil((WORLD.x1 - WORLD.x0) / step) + 1
  const rows = Math.ceil((WORLD.y1 - WORLD.y0) / step) + 1
  const pts: [number, number][] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c
      pts.push([WORLD.x0 + c * step + (noise(k) - 0.5) * step * 0.75, WORLD.y0 + r * step + (noise(k + 977) - 0.5) * step * 0.75])
    }
  }
  const out: { points: string; fill: string }[] = []
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c
      const quad = [a, a + 1, a + cols + 1, a + cols]
      const tris = (r + c) % 2 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]
      tris.forEach((tri, i) => {
        const p = tri.map((q) => pts[quad[q]])
        const x = (p[0][0] + p[1][0] + p[2][0]) / 3
        const y = (p[0][1] + p[1][1] + p[2][1]) / 3
        const seed = a * 2 + i
        const light = Math.max(0, 1 - Math.hypot(x / 1300, y / 950))
        let near = BRANCHES.turret
        let best = Infinity
        for (const id of BRANCH_IDS) {
          const b = BRANCHES[id]
          const d = Math.hypot(x - b.at[0] * 1.4, y - b.at[1] * 1.4)
          if (d < best) {
            best = d
            near = b
          }
        }
        const tint = 0.11 * Math.max(0, 1 - best / 700)
        const base = [10 + light * 14, 21 + light * 26, 17 + light * 20].map((v) => v + noise(seed) * 9)
        const mix = rgb(near.color).map((v, k) => Math.round(base[k] * (1 - tint) + v * tint))
        out.push({ points: p.map((q) => q.map(Math.round).join(',')).join(' '), fill: `rgb(${mix.join(',')})` })
      })
    }
  }
  return out
}

const MESH = buildMesh()

const Ground = memo(function Ground(): React.JSX.Element {
  return (
    <>
      {MESH.map((m, i) => (
        <polygon key={i} points={m.points} fill={m.fill} stroke={m.fill} />
      ))}
    </>
  )
})

/** Liaison à deux pans (un clair, un sombre) du nœud `a` au nœud `b`. */
function Beam({ a, b, color, state }: { a: Point; b: Point; color: string; state: 'lit' | 'open' | 'off' }): React.JSX.Element {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const w = state === 'lit' ? 9 : 6
  const nx = (-(b[1] - a[1]) / len) * w
  const ny = ((b[0] - a[0]) / len) * w
  const side = (k: number): string => `${a[0]},${a[1]} ${a[0] + nx * k},${a[1] + ny * k} ${b[0] + nx * k * 0.6},${b[1] + ny * k * 0.6} ${b[0]},${b[1]}`
  const fill = state === 'off' ? '#3a4a42' : color
  return (
    <g className={`sm-beam ${state}`}>
      <polygon points={side(1)} fill={fill} />
      <polygon points={side(-1)} fill={fill} style={{ filter: 'brightness(0.6)' }} />
      {state === 'lit' && <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="sm-flow" />}
    </g>
  )
}

// ------------------------------------------------------------------------- nœuds

/** Gemme hexagonale à six facettes, éclairée en haut à gauche. */
function Gem(): React.JSX.Element {
  const corners = [
    [50, 2], [92, 26], [92, 74], [50, 98], [8, 74], [8, 26]
  ]
  const shades = [1, 0.8, 0.58, 0.48, 0.72, 1.18]
  return (
    <svg className="sm-gem" viewBox="0 0 100 100" aria-hidden="true">
      <polygon className="sm-rim" points={corners.map((c) => c.join(',')).join(' ')} />
      {corners.map((c, i) => {
        const d = corners[(i + 1) % corners.length]
        return <polygon key={i} className="sm-facet" points={`50,50 ${c.join(',')} ${d.join(',')}`} style={{ filter: `brightness(${shades[i]})` }} />
      })}
    </svg>
  )
}

/** Vrai pendant 0,8 s quand `value` augmente (jamais au premier affichage) : sert à jouer l'animation d'achat. */
export function useBump(value: number): boolean {
  const prev = useRef(value)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (value <= prev.current) {
      prev.current = value
      return
    }
    prev.current = value
    setOn(true)
    const id = setTimeout(() => setOn(false), 800)
    return () => clearTimeout(id)
  }, [value])
  return on
}

interface NodeProps {
  at: Point
  color: string
  selected: boolean
  onSelect: () => void
}

const place = (at: Point, color: string): React.CSSProperties => ({ left: at[0], top: at[1], '--c': color }) as React.CSSProperties

function UnlockNode({ def, at, color, selected, onSelect }: NodeProps & { def: UnlockDef }): React.JSX.Element {
  useT()
  const progress = useStore((s) => s.progress)
  const owned = progress.unlocked.includes(def.id)
  const blocked = def.requires !== undefined && !progress.unlocked.includes(def.requires)
  const state = owned ? 'owned' : blocked ? 'blocked' : progress.points >= def.cost ? 'ready' : 'poor'
  const Icon = UNLOCK_ICONS[def.id]
  const bought = useBump(owned ? 1 : 0)
  return (
    <button className={`sm-node ${state}${selected ? ' sel' : ''}${bought ? ' bought' : ''}`} style={place(at, color)} onClick={onSelect} aria-pressed={selected}>
      <span className="sm-badge">
        <Gem />
        <Icon className="sm-ico" />
      </span>
      <span className="sm-name">{t(def.nameKey)}</span>
      <span className="sm-cost">{owned ? t('skills.owned') : blocked ? t('skills.blocked') : `${def.cost} ${t('common.pts')}`}</span>
    </button>
  )
}

function PerkNode({ def, index, at, color, selected, onSelect }: NodeProps & { def: PerkDef; index: number }): React.JSX.Element {
  useT()
  const rank = useStore((s) => s.progress.perks[index] ?? 0)
  const points = useStore((s) => s.progress.points)
  const max = def.costs.length
  const state = rank >= max ? 'owned' : points >= def.costs[rank] ? 'ready' : 'poor'
  const Icon = PERK_ICONS[def.id]
  const bought = useBump(rank)
  return (
    <button className={`sm-node ${state}${rank > 0 ? ' started' : ''}${selected ? ' sel' : ''}${bought ? ' bought' : ''}`} style={place(at, color)} onClick={onSelect} aria-pressed={selected}>
      <span className="sm-badge">
        <Gem />
        <Icon className="sm-ico" />
      </span>
      <span className="sm-name">{t(def.nameKey)}</span>
      <span className="sm-pips" aria-label={t('skills.rankAria', { r: rank, m: max })}>
        {Array.from({ length: max }, (_, i) => (
          <i key={i} className={i < rank ? 'on' : ''} />
        ))}
      </span>
    </button>
  )
}

// ------------------------------------------------------------------------- toile

interface View {
  /** Point de la toile au centre de la zone libre. */
  x: number
  y: number
  /** Zoom. */
  k: number
}

/** La vue est gardée d'une visite à l'autre tant que le jeu est ouvert. */
let savedView: View | null = null

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

export function SkillMap({ selected, onSelect }: { selected: Sel | null; onSelect: (sel: Sel | null) => void }): React.JSX.Element {
  useT()
  const unlocked = useStore((s) => s.progress.unlocked)
  const perks = useStore((s) => s.progress.perks)
  const box = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const view = useRef<View>({ x: 0, y: 0, k: 1 })
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null)
  const dragged = useRef(false)

  const center = useCallback((): Point => {
    const el = box.current
    return el ? [el.clientWidth / 2, el.clientHeight / 2] : [0, 0]
  }, [])

  const apply = useCallback(
    (next: View, smooth = false): void => {
      const v = {
        k: clamp(next.k, ZOOM.min, ZOOM.max),
        x: clamp(next.x, WORLD.x0 + 500, WORLD.x1 - 500),
        y: clamp(next.y, WORLD.y0 + 350, WORLD.y1 - 350)
      }
      view.current = v
      savedView = v
      const el = world.current
      if (!el) return
      const [cx, cy] = center()
      el.style.transition = smooth ? 'transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none'
      el.style.transform = `translate(${cx - v.x * v.k}px, ${cy - v.y * v.k}px) scale(${v.k})`
    },
    [center]
  )

  /** Zoom de `factor` en gardant fixe le point (px, py) de la zone visible. */
  const zoomAt = useCallback(
    (factor: number, px: number, py: number, smooth = false): void => {
      const v = view.current
      const [cx, cy] = center()
      const k = clamp(v.k * factor, ZOOM.min, ZOOM.max)
      apply({ k, x: v.x + (px - cx) / v.k - (px - cx) / k, y: v.y + (py - cy) / v.k - (py - cy) / k }, smooth)
    },
    [apply, center]
  )

  const home = useCallback(
    (smooth: boolean): void => {
      const el = box.current
      if (!el) return
      const [cx, cy] = center()
      apply({ x: 0, y: 0, k: clamp(Math.min(cx / 820, cy / 540), 0.45, 1) }, smooth)
    },
    [apply, center]
  )

  const focusOn = (at: Point): void => apply({ x: at[0], y: at[1], k: Math.max(view.current.k, 0.9) }, true)

  useEffect(() => {
    const el = box.current
    if (!el) return
    if (savedView) apply(savedView)
    else home(false)
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const scale = r.width / el.clientWidth || 1
      zoomAt(Math.exp(-e.deltaY * 0.0015), (e.clientX - r.left) / scale, (e.clientY - r.top) / scale)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    const resize = new ResizeObserver(() => apply(view.current))
    resize.observe(el)
    return () => {
      el.removeEventListener('wheel', wheel)
      resize.disconnect()
    }
  }, [apply, home, zoomAt])

  // La fiche s'ouvre à droite : si elle recouvre le nœud choisi, la toile se décale pour le laisser visible.
  useEffect(() => {
    const el = box.current
    if (!el || !selected) return
    const at = selected.kind === 'unlock' ? UNLOCK_POS[selected.id] : PERK_POS[selected.id]
    const v = view.current
    const limit = el.clientWidth - PANEL_EM * parseFloat(getComputedStyle(el).fontSize) - 90 * v.k
    const screenX = el.clientWidth / 2 + (at[0] - v.x) * v.k
    if (limit > 0 && screenX > limit) apply({ ...v, x: v.x + (screenX - limit) / v.k }, true)
  }, [selected, apply])

  const down = (e: React.PointerEvent): void => {
    if (e.button === 2 || (e.target as Element).closest('.sm-tools')) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
    dragged.current = false
  }
  const move = (e: React.PointerEvent): void => {
    const d = drag.current
    const el = box.current
    if (!d || d.id !== e.pointerId || !el) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    // En dessous de quelques pixels, c'est un clic : on ne capture pas la souris, le nœud le reçoit.
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 5) return
      d.moved = true
      dragged.current = true
      el.setPointerCapture(e.pointerId)
      el.classList.add('dragging')
    }
    d.x = e.clientX
    d.y = e.clientY
    const k = view.current.k * (el.getBoundingClientRect().width / el.clientWidth || 1)
    apply({ ...view.current, x: view.current.x - dx / k, y: view.current.y - dy / k })
  }
  const up = (): void => {
    drag.current = null
    box.current?.classList.remove('dragging')
  }

  const key = (e: React.KeyboardEvent): void => {
    const v = view.current
    const step = 120 / v.k
    const moves: Record<string, Partial<View>> = {
      ArrowLeft: { x: v.x - step },
      ArrowRight: { x: v.x + step },
      ArrowUp: { y: v.y - step },
      ArrowDown: { y: v.y + step },
      '+': { k: v.k * 1.2 },
      '-': { k: v.k / 1.2 }
    }
    if (moves[e.key]) {
      e.preventDefault()
      apply({ ...v, ...moves[e.key] }, true)
    } else if (e.key === '0') home(true)
  }

  const zoomButton = (factor: number): void => {
    const [cx, cy] = center()
    zoomAt(factor, cx, cy, true)
  }

  /** Au clavier, la vue suit le nœud qui prend le focus. */
  const follow = (e: React.FocusEvent): void => {
    const node = e.target as HTMLElement
    if (node.matches('.sm-node:focus-visible, .sm-gate:focus-visible')) apply({ ...view.current, x: parseFloat(node.style.left), y: parseFloat(node.style.top) }, true)
  }

  const owns = (id: UnlockId): boolean => unlocked.includes(id)

  return (
    <div
      ref={box}
      className="sm"
      tabIndex={0}
      aria-label={t('skills.mapAria')}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
      onFocus={follow}
      onClickCapture={(e) => {
        // Le clic qui termine un glissement ne doit rien sélectionner.
        if (dragged.current) e.stopPropagation()
        dragged.current = false
      }}
      onClick={(e) => {
        if (!(e.target as Element).closest('button')) onSelect(null)
      }}
    >
      <div ref={world} className="sm-world">
        <svg className="sm-ground" style={{ left: WORLD.x0, top: WORLD.y0 }} width={WORLD.x1 - WORLD.x0} height={WORLD.y1 - WORLD.y0} viewBox={`${WORLD.x0} ${WORLD.y0} ${WORLD.x1 - WORLD.x0} ${WORLD.y1 - WORLD.y0}`} aria-hidden="true">
          <Ground />
          {BRANCH_IDS.map((id) => (
            <Beam key={id} a={[0, 0]} b={BRANCHES[id].at} color={BRANCHES[id].color} state="lit" />
          ))}
          {UNLOCKS.map((u) => {
            const from = u.requires ? UNLOCK_POS[u.requires] : BRANCHES[u.branch].at
            const state = owns(u.id) ? 'lit' : u.requires && !owns(u.requires) ? 'off' : 'open'
            return <Beam key={u.id} a={from} b={UNLOCK_POS[u.id]} color={BRANCHES[u.branch].color} state={state} />
          })}
          {PERKS.map((p, i) => (
            <Beam key={p.id} a={BRANCHES[perkBranch(p)].at} b={PERK_POS[p.id]} color={BRANCHES[perkBranch(p)].color} state={(perks[i] ?? 0) > 0 ? 'lit' : 'open'} />
          ))}
        </svg>

        <div className="sm-hub" aria-hidden="true">
          <HudIcon name="crystal" />
        </div>

        {BRANCH_IDS.map((id) => {
          const b = BRANCHES[id]
          return (
            <button key={id} className="sm-gate" style={place(b.at, b.color)} onClick={() => focusOn(b.at)}>
              <span className="sm-badge">
                <Gem />
                <HudIcon name={b.icon} className="sm-ico" />
              </span>
              <span className="sm-title">{t(b.title)}</span>
              {b.note && <span className="sm-cost">{t(b.note)}</span>}
            </button>
          )
        })}

        {UNLOCKS.map((u) => (
          <UnlockNode key={u.id} def={u} at={UNLOCK_POS[u.id]} color={BRANCHES[u.branch].color} selected={selected?.kind === 'unlock' && selected.id === u.id} onSelect={() => onSelect({ kind: 'unlock', id: u.id })} />
        ))}
        {PERKS.map((p, i) => (
          <PerkNode key={p.id} def={p} index={i} at={PERK_POS[p.id]} color={BRANCHES[perkBranch(p)].color} selected={selected?.kind === 'perk' && selected.id === p.id} onSelect={() => onSelect({ kind: 'perk', id: p.id })} />
        ))}
      </div>

      <div className="sm-tools">
        <button onClick={() => zoomButton(1.25)} title={t('skills.zoomIn')} aria-label={t('skills.zoomIn')}>
          +
        </button>
        <button onClick={() => zoomButton(0.8)} title={t('skills.zoomOut')} aria-label={t('skills.zoomOut')}>
          −
        </button>
        <button className="home" onClick={() => home(true)}>
          {t('skills.recenter')}
        </button>
        <span>{t('skills.mapHint')}</span>
      </div>
    </div>
  )
}
