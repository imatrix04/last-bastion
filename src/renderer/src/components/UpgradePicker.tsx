import { useEffect, useRef, type CSSProperties } from 'react'
import { DEFAULT_COLORS } from '../game/config/appearance'
import { OVERLOAD } from '../game/config/config'
import { TESLA_BRANCHES, TESLA_MAX_LEVEL, TESLA_SPEC_LEVEL, type TeslaBranch } from '../game/config/teslas'
import { TURRET_BASE_MAX_LEVEL, TURRET_BRANCHES, TURRET_MAX_LEVEL, TURRET_PLAIN_MAX, type Branch } from '../game/config/turrets'
import { gameBridge } from '../game/gameBridge'
import { t, useT } from '../i18n'
import { rich } from '../i18n/rich'
import { drawTurret } from '../game/sprites'
import { drawTesla } from '../game/structures'
import { unlockMask } from '../game/config/progress'
import { TURRET_SPEC_LEVEL, branchUnlocked, teslaStats, turretStats } from '../game/stats'
import type { ChoiceRequest } from '../game/types'
import { useStore } from '../store'

type Kind = ChoiceRequest['kind']
type Specialized = Exclude<Branch, 0>

const fmt = (v: number): string => String(Math.round(v * 100) / 100)

/** Petite tourelle ou Tesla animée qui tire en boucle, pour montrer à quoi ressemble la branche. */
function Preview({ kind, branch }: { kind: Kind; branch: Specialized }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const rate = kind === 'tesla' ? teslaStats(TESLA_SPEC_LEVEL, branch).fireRate : turretStats(TURRET_SPEC_LEVEL, branch).fireRate
    let raf = 0
    const t0 = performance.now()
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame)
      const time = (now - t0) / 1000
      const cycle = time * rate
      const recoil = Math.max(0, 1 - (cycle % 1) * 5)
      ctx.setTransform(2, 0, 0, 2, 0, 0)
      ctx.clearRect(0, 0, 48, 48)
      ctx.fillStyle = 'rgba(31, 51, 36, 0.9)'
      ctx.fillRect(0, 0, 48, 48)
      if (kind === 'tesla') {
        // La Tesla se dessine au centre de sa case (40 px) : on la ramène au centre de la vignette.
        ctx.translate(4, 9)
        drawTesla(ctx, { col: 0, row: 0, level: TESLA_SPEC_LEVEL, branch, recoil, web: 0, boost: 0 }, time)
      } else {
        const look = { level: TURRET_SPEC_LEVEL, branch, angle: -0.5 + Math.sin(time * 0.9) * 0.5, recoil, side: Math.floor(cycle) % 2 === 0 ? 1 : -1, pop: 0 }
        drawTurret(ctx, 24, 24, look, time)
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [kind, branch])

  return <canvas ref={ref} className="pcard-preview" width={96} height={96} />
}

interface Stat {
  label: string
  from: number
  to: number
  unit?: string
}

function StatRow({ label, from, to, unit }: Stat): React.JSX.Element {
  const cls = to > from ? 'up' : to < from ? 'down' : ''
  return (
    <div className="pstat">
      <span>{label}</span>
      <span className={`val ${cls}`}>
        {fmt(from)} → <b>{fmt(to)}</b>
        {unit ? ` ${unit}` : ''}
      </span>
    </div>
  )
}

/** Contenu d'une carte, calculé à l'affichage (suit la langue et la configuration). */
interface Card {
  branch: Specialized
  name: string
  blurb: string
  accent: string
  cost: number
  stats: Stat[]
  foot: string
}

function turretCard(branch: 1 | 2): Card {
  const def = TURRET_BRANCHES[branch]
  const cur = turretStats(TURRET_PLAIN_MAX, 0)
  const s = def.levels[0].stats
  const top = def.levels[TURRET_BASE_MAX_LEVEL - TURRET_PLAIN_MAX - 1].stats
  return {
    branch,
    name: t(def.nameKey),
    blurb: t(def.blurbKey),
    accent: def.accent,
    cost: def.levels[0].cost,
    stats: [
      { label: t('picker.speed'), from: cur.fireRate, to: s.fireRate, unit: t('unit.shots') },
      { label: t('picker.damage'), from: cur.damage, to: s.damage },
      { label: t('picker.hp'), from: cur.hp, to: s.hp },
      { label: t('picker.range'), from: cur.range, to: s.range },
      { label: t('picker.dps'), from: Math.round(cur.damage * cur.fireRate), to: Math.round(s.damage * s.fireRate) }
    ],
    foot: t('picker.foot', { base: TURRET_BASE_MAX_LEVEL, max: TURRET_MAX_LEVEL, rate: top.fireRate, damage: top.damage, range: top.range })
  }
}

function teslaCard(branch: TeslaBranch): Card {
  const def = TESLA_BRANCHES[branch]
  const cur = teslaStats(TESLA_SPEC_LEVEL - 1, 0)
  const s = def.levels[0]
  const top = def.levels[def.levels.length - 1]
  const params = { max: TESLA_MAX_LEVEL, damage: top.damage, targets: top.targets }
  const stats: Stat[] = [
    { label: t('picker.speed'), from: cur.fireRate, to: s.fireRate, unit: t('unit.shots') },
    { label: t('picker.damage'), from: cur.damage, to: s.damage },
    { label: t('row.chain'), from: cur.targets, to: s.targets },
    { label: t('picker.hp'), from: cur.hp, to: s.hp },
    { label: t('picker.range'), from: cur.range, to: s.range }
  ]
  if (s.stun) stats.push({ label: t('row.stun'), from: 0, to: s.stun, unit: 's' })
  if (s.rampMax) stats.push({ label: t('picker.ramp'), from: 1, to: s.rampMax })
  return {
    branch,
    name: t(def.nameKey),
    blurb: t(def.blurbKey),
    accent: def.accent,
    cost: s.cost,
    stats,
    foot: top.stun
      ? t('picker.footStasis', { ...params, stun: top.stun })
      : top.rampMax
        ? t('picker.footOverload', { ...params, ramp: top.rampMax, time: OVERLOAD.rampSeconds })
        : t('picker.footChain', params)
  }
}

/** Pop-up de choix de la spécialisation (niveau 4) d'une tourelle ou d'une Tesla : des cartes comparées au bâtiment actuel, choix à la souris. */
export function UpgradePicker({ request }: { request: ChoiceRequest }): React.JSX.Element {
  useT()
  const { kind } = request
  const gold = useStore((s) => s.hud.golds[request.player] ?? 0)
  const color = useStore((s) => s.hud.colors[request.player]) ?? DEFAULT_COLORS[request.player]
  const unlocked = useStore((s) => s.progress.unlocked)
  const mask = unlockMask(unlocked)
  const close = useStore((s) => s.closeChoice)
  const cards = kind === 'tesla' ? ([1, 2, 3] as const).map(teslaCard) : ([1, 2] as const).map(turretCard)

  const pick = (card: Card | undefined): void => {
    if (!card || !branchUnlocked(mask, kind, card.branch) || gold < card.cost) return
    gameBridge.current?.pickBranch(request, card.branch)
    close()
  }

  // Raccourcis 1 / 2 / 3 en plus de la souris
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat) return
      const m = /^(?:Digit|Numpad)([1-3])$/.exec(e.code)
      if (m) pick(cards[Number(m[1]) - 1])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="screen overlay" onClick={close}>
      <div className={`picker n${cards.length}`} onClick={(e) => e.stopPropagation()} style={{ '--pc': color } as CSSProperties}>
        <h2>
          <span className="who">{t('player.short', { n: request.player + 1 })}</span>{' '}
          {kind === 'tesla' ? t('picker.titleTesla', { n: TESLA_SPEC_LEVEL }) : t('picker.title', { n: TURRET_SPEC_LEVEL })}
        </h2>
        <p className="hint">
          {rich(kind === 'tesla' ? 'picker.hint3' : 'picker.hint', { k1: <kbd>1</kbd>, k2: <kbd>2</kbd>, k3: <kbd>3</kbd>, esc: <kbd>{t('key.escape')}</kbd> })}
        </p>
        <div className="pcards">
          {cards.map((card, i) => {
            const locked = !branchUnlocked(mask, kind, card.branch)
            const poor = !locked && gold < card.cost
            return (
              <button
                key={card.branch}
                className={`pcard${poor ? ' poor' : ''}${locked ? ' locked' : ''}`}
                style={{ '--ac': card.accent } as CSSProperties}
                onClick={() => pick(card)}
                disabled={poor || locked}
              >
                <span className="pnum">{i + 1}</span>
                <Preview kind={kind} branch={card.branch} />
                <span className="pname">{card.name}</span>
                <span className="pblurb">{card.blurb}</span>
                <div className="pstats">
                  {card.stats.map((s) => (
                    <StatRow key={s.label} {...s} />
                  ))}
                </div>
                <p className="pfoot">{card.foot}</p>
                {locked ? (
                  <span className="plock">{t('picker.locked')}</span>
                ) : (
                  <span className="pcost">{poor ? t('picker.missing', { cost: card.cost, missing: Math.ceil(card.cost - gold) }) : t('common.goldAmount', { n: card.cost })}</span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
