import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { DEFAULT_COLORS } from '../game/config/appearance'
import { useT } from '../i18n'
import { rich } from '../i18n/rich'
import { BUILD_ORDER, BUILDS } from '../game/config/constants'
import { buildUnlocked } from '../game/config/progress'
import { CONTROLS, FOLD_HUD, SKIP_WAVE } from '../game/config/controls'
import type { AbilityHud } from '../game/types'
import { Coin } from './Coin'
import { HudIcon } from './HudIcons'
import { PERK_ICONS } from './icons'
import { gameBridge } from '../game/gameBridge'
import { useStore } from '../store'
import { useKeyLabels } from '../useKeyLabels'

const ABILITY_NAMES = {
  fireBullets: 'perk.fireBullets.name',
  frostWave: 'perk.frostWave.name',
  repairKit: 'perk.repairKit.name',
  flare: 'perk.flare.name'
} as const

/** Or affiché : le nombre glisse vers sa nouvelle valeur, la pièce brille à chaque gain, un « +N » s'envole (rouge « −N » à la dépense). */
function GoldChip({ gold, tag, color }: { gold: number; tag?: string; color?: string }): React.JSX.Element {
  const t = useT()
  const [shown, setShown] = useState(gold)
  const [pops, setPops] = useState<{ id: number; amount: number }[]>([])
  const [flash, setFlash] = useState<'gain' | 'spend' | ''>('')
  const prev = useRef(gold)
  const shownRef = useRef(gold)
  const nextId = useRef(0)

  useEffect(() => {
    const delta = Math.floor(gold) - Math.floor(prev.current)
    prev.current = gold
    if (delta === 0) return
    // Les petits gains continus (mode dev) ne créent pas un « +N » à chaque mise à jour.
    if (Math.abs(delta) >= 3) {
      const id = nextId.current++
      setPops((p) => [...p.slice(-4), { id, amount: delta }])
      window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 900)
    }
    setFlash(delta > 0 ? 'gain' : 'spend')
    const timer = window.setTimeout(() => setFlash(''), 260)
    return () => window.clearTimeout(timer)
  }, [gold])

  useEffect(() => {
    let raf = 0
    const tick = (): void => {
      const diff = gold - shownRef.current
      shownRef.current = Math.abs(diff) < 0.6 ? gold : shownRef.current + diff * 0.2
      setShown(shownRef.current)
      if (shownRef.current !== gold) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [gold])

  return (
    <div className={`chip gold${flash ? ` ${flash}` : ''}${tag ? ' tagged' : ''}`} style={color ? ({ '--pc': color } as CSSProperties) : undefined}>
      {tag && <span className="gold-tag">{tag}</span>}
      <Coin />
      <b>{Math.round(shown)}</b>
      <span className="muted">{t('hud.gold')}</span>
      {pops.map((p) => (
        <span key={p.id} className={`gold-pop ${p.amount > 0 ? 'up' : 'down'}`}>
          {p.amount > 0 ? '+' : '−'}
          {Math.abs(p.amount)}
        </span>
      ))}
    </div>
  )
}

const FOLD_KEY = 'lb.hudFolded'

/** Barre de construction repliée ou non, retenue d'une partie à l'autre ; la touche H la bascule. */
function useFolded(): [boolean, () => void] {
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(FOLD_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggle = (): void =>
    setFolded((f) => {
      try {
        localStorage.setItem(FOLD_KEY, f ? '0' : '1')
      } catch {
        /* stockage indisponible : le repli ne sera pas retenu */
      }
      return !f
    })
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === FOLD_HUD && !e.repeat) toggleRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return [folded, toggle]
}

export function Hud(): React.JSX.Element {
  const t = useT()
  const [folded, toggleFold] = useFolded()
  const hud = useStore((s) => s.hud)
  const playerCount = useStore((s) => s.playerCount)
  const mode = useStore((s) => s.mode)
  const peerOnline = useStore((s) => s.peerOnline)
  const label = useKeyLabels()

  const ratio = hud.baseMax > 0 ? hud.baseHp / hud.baseMax : 0
  const barColor = ratio > 0.5 ? '#66bb6a' : ratio > 0.25 ? '#ffa726' : '#ef5350'
  // En ligne, chacun joue avec les touches du joueur 1 ; l'hôte est le joueur 1, l'invité le joueur 2.
  const myIndex = mode === 'client' ? 1 : 0

  return (
    <div className="hud">
      <div className="hud-top">
        <div className="hud-left">
          {Array.from({ length: playerCount }, (_, i) => (
            <GoldChip
              key={i}
              gold={hud.golds[i] ?? 0}
              tag={playerCount > 1 ? t('player.short', { n: i + 1 }) : undefined}
              color={playerCount > 1 ? (hud.colors[i] ?? DEFAULT_COLORS[i]) : undefined}
            />
          ))}
          <div className="chip kills">
            <HudIcon name="skull" />
            <b>{hud.kills}</b>
            <span className="muted">{t('hud.kills')}</span>
          </div>
          {hud.dev && <div className="chip dev">{t('hud.dev')}</div>}
        </div>

        <div className="chip wave">
          {hud.phase === 'prep' ? (
            <>
              {rich('hud.waveIn', { wave: <b>{hud.wave + 1}</b>, time: <b>{hud.countdown}s</b> })}
              <span className="muted">{rich('hud.skip', { key: <kbd>{label(SKIP_WAVE)}</kbd> })}</span>
            </>
          ) : (
            <>
              {rich('hud.wave', { wave: <b>{hud.wave}</b> })}
              <span className="muted">{t('hud.enemies', { n: hud.enemies })}</span>
              {hud.chain > 0 && (
                <button className="chain-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => gameBridge.current?.skipWave()}>
                  ⚡ {rich('hud.chain', { key: <kbd>{label(SKIP_WAVE)}</kbd>, n: <b>+{hud.chain}</b> })}
                </button>
              )}
            </>
          )}
        </div>

        <div className="chip base">
          <HudIcon name="crystal" />
          <span className="muted">{t('hud.base')}</span>
          <div className="bar">
            <div className="fill" style={{ width: `${ratio * 100}%`, background: barColor }} />
          </div>
          <b>{hud.baseHp}</b>
        </div>
      </div>

      {mode === 'host' && (
        <div className={`chip net-status ${peerOnline ? 'on' : 'off'}`}>
          {peerOnline ? `${t('hud.p2On')}${hud.ping > 0 ? ` · ${hud.ping} ms` : ''}` : t('hud.p2Off')}
        </div>
      )}
      {mode === 'client' && hud.ping > 0 && <div className={`chip net-status ${hud.ping < 120 ? 'on' : 'off'}`}>{t('hud.latency', { n: hud.ping })}</div>}

      <div className="hud-foot">
        <AbilityDock
          stacked={mode === 'local' && playerCount > 1}
          players={(mode === 'local' ? Array.from({ length: playerCount }, (_, i) => i) : [myIndex]).map((i) => ({
            index: i,
            keyIndex: mode === 'local' ? i : 0,
            color: hud.colors[i] ?? DEFAULT_COLORS[i],
            abilities: hud.abilities[i] ?? []
          }))}
        />
        <div className="hud-bottom">
          {mode === 'local' ? (
            Array.from({ length: playerCount }, (_, i) => (
              <BuildBar key={i} index={i} keyIndex={i} selected={hud.selected[i] ?? 0} unlocks={hud.unlocks[i] ?? 0} gold={hud.golds[i] ?? 0} color={hud.colors[i] ?? DEFAULT_COLORS[i]} folded={folded} onFold={toggleFold} />
            ))
          ) : (
            <BuildBar index={myIndex} keyIndex={0} selected={hud.selected[myIndex] ?? 0} unlocks={hud.unlocks[myIndex] ?? 0} gold={hud.golds[myIndex] ?? 0} color={hud.colors[myIndex] ?? DEFAULT_COLORS[myIndex]} folded={folded} onFold={toggleFold} />
          )}
        </div>
      </div>
    </div>
  )
}

/** Capacités actives, en bas à droite, détachées de la barre de construction (elles restent visibles quand elle est repliée).
    `stacked` : en coop sur le même clavier, la barre du joueur 2 occupe le coin ; les capacités passent au-dessus. */
function AbilityDock({
  players,
  stacked
}: {
  players: { index: number; keyIndex: number; color: string; abilities: AbilityHud[] }[]
  stacked: boolean
}): React.JSX.Element {
  const t = useT()
  const label = useKeyLabels()
  return (
    <div className={`ability-dock${stacked ? ' stacked' : ''}`}>
      {players
        .filter((p) => p.abilities.length > 0)
        .map((p) => (
          <div key={p.index} className="abilities" style={{ '--pc': p.color } as CSSProperties}>
            {players.length > 1 && <span className="who">{t('player.short', { n: p.index + 1 })}</span>}
            {p.abilities.map((a, i) => {
              const Icon = PERK_ICONS[a.id]
              const active = a.on > 0
              const ready = !active && a.cd <= 0
              // Pendant l'effet la jauge se vide (durée restante) ; ensuite elle se remplit jusqu'à la recharge complète.
              const fill = active ? a.on / a.onMax : a.cdMax > 0 ? 1 - a.cd / a.cdMax : 1
              return (
                <div key={a.id} className={`ability ${a.id}${active ? ' active' : ready ? ' ready' : ''}`} title={t(ABILITY_NAMES[a.id])}>
                  <span className="num">
                    <kbd>{label(CONTROLS[p.keyIndex].abilities[i])}</kbd>
                  </span>
                  <Icon className="ability-ico" />
                  <span className="ability-bar">
                    <i style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` }} />
                  </span>
                  <span className="ability-time">{active ? `${Math.ceil(a.on)} s` : ready ? t('hud.ready') : `${Math.ceil(a.cd)} s`}</span>
                </div>
              )
            })}
          </div>
        ))}
    </div>
  )
}

/** `index` : quel joueur (couleur, sélection) · `keyIndex` : quelles touches afficher. */
function BuildBar({
  index,
  keyIndex,
  selected,
  unlocks,
  gold,
  color,
  folded,
  onFold
}: {
  index: number
  keyIndex: number
  selected: number
  unlocks: number
  gold: number
  color: string
  folded: boolean
  onFold: () => void
}): React.JSX.Element {
  const t = useT()
  const label = useKeyLabels()
  const c = CONTROLS[keyIndex]

  // Effets (balayage, éclat) joués seulement quand on ouvre ou ferme, pas à l'affichage de la partie.
  const [toggles, setToggles] = useState(0)
  const wasFolded = useRef(folded)
  useEffect(() => {
    if (wasFolded.current === folded) return
    wasFolded.current = folded
    setToggles((n) => n + 1)
  }, [folded])
  const fx = toggles === 0 ? '' : folded ? ' closing' : ' opening'

  return (
    <div className={`buildbar${folded ? ' folded' : ''}${fx}`} style={{ '--pc': color } as CSSProperties}>
      {toggles > 0 && <span key={toggles} className="bb-fx" aria-hidden="true" />}
      <div className="head">
        <div className="who">{t('player.short', { n: index + 1 })}</div>
        <span className="current" aria-hidden={!folded}>
          <HudIcon name={BUILD_ORDER[selected]} />
          {t(BUILDS[BUILD_ORDER[selected]].nameKey)}
        </span>
        <button
          className="fold"
          title={t(folded ? 'hud.unfold' : 'hud.fold')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onFold}
        >
          <span className="chevron">▼</span> <kbd>{label(FOLD_HUD)}</kbd>
        </button>
      </div>
      {/* Toujours monté : sa taille s'anime entre 0 et « auto » au repli. */}
      <div className="bb-body" inert={folded}>
        <div className="slots">
          {BUILD_ORDER.map((kind, i) => {
            // Bâtiment non débloqué : pas de case (les autres gardent leur numéro de touche).
            if (!buildUnlocked(unlocks, kind)) return null
            const def = BUILDS[kind]
            const cls = ['slot', i === selected ? 'on' : '', gold < def.cost ? 'poor' : ''].join(' ')
            return (
              <div
                key={kind}
                className={cls}
                style={{ '--i': i } as CSSProperties}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => gameBridge.current?.selectBuild(keyIndex, i)}
              >
                <span className="num">{i + 1}</span>
                <HudIcon name={kind} className="glyph" />
                <span className="name">{t(def.nameKey)}</span>
                <span className="cost">
                  <Coin />
                  {def.cost}
                </span>
              </div>
            )
          })}
        </div>
        <div className="keys">
          {rich('hud.keys', {
            prev: <kbd>{label(c.prev)}</kbd>,
            next: <kbd>{label(c.next)}</kbd>,
            place: <kbd>{label(c.place)}</kbd>,
            upgrade: <kbd>{label(c.upgrade)}</kbd>,
            remove: <kbd>{label(c.remove)}</kbd>,
            target: <kbd>{label(c.target)}</kbd>,
            repairAll: <kbd>{label(c.repairAll)}</kbd>
          })}
          <button className="repair-all" onMouseDown={(e) => e.preventDefault()} onClick={() => gameBridge.current?.repairAll(keyIndex)}>
            🔧 {t('hud.repairAll')} <kbd>{label(c.repairAll)}</kbd>
          </button>
        </div>
      </div>
    </div>
  )
}
