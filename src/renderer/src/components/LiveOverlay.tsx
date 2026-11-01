import { useEffect, useState } from 'react'
import type { LiveEvent } from '../../../shared/live'
import type { EnemyKind } from '../game/config/constants'
import { gameBridge } from '../game/gameBridge'

/** Compte TikTok dont on écoute le live (mode live, développement uniquement). */
const LIVE_USERNAME = 'lastbastionFR'
const KEEP = 6
/** Likes nécessaires pour faire apparaître un petit monstre, et plafond par événement (un gros paquet de likes ne noie pas le jeu). */
const LIKES_PER_MOB = 10
const MAX_MOBS_PER_EVENT = 8
const SMALL_MOBS: EnemyKind[] = ['grunt', 'runner', 'jumper']

/** Plafond d'ennemis à l'écran pour les cadeaux (au-dessus de celui des likes). */
const GIFT_ENEMY_CAP = 500

interface GiftTier {
  /** Valeur du cadeau à l'unité : exactement `coins`, ou `coins` et plus si `orMore`. */
  coins: number
  orMore?: boolean
  kinds: EnemyKind[]
  /** Monstres par cadeau, et plafond par événement. */
  perGift: number
  max: number
  /** Nom (pluriel) affiché dans l'annonce, et couleur de l'annonce. */
  noun: string
  color: string
}

/** Cadeaux qui déclenchent une invasion. Le plus grand palier atteint (`orMore`) passe après les valeurs exactes. */
const GIFT_TIERS: GiftTier[] = [
  { coins: 1, kinds: SMALL_MOBS, perGift: 30, max: 300, noun: 'mobs', color: '#ffca28' },
  { coins: 2, kinds: ['spitter'], perGift: 5, max: 50, noun: 'spitters', color: '#9ccc65' },
  { coins: 5, kinds: ['splitter'], perGift: 10, max: 100, noun: 'splitters', color: '#26c6a2' },
  { coins: 10, kinds: ['brute'], perGift: 10, max: 60, noun: 'brutes', color: '#ff7043' },
  { coins: 20, kinds: ['boss'], perGift: 5, max: 30, noun: 'bosses', color: '#ef5350' },
  { coins: 50, orMore: true, kinds: ['rageboss'], perGift: 3, max: 12, noun: 'super bosses', color: '#d500f9' }
]

const tierOf = (coins: number): GiftTier | undefined =>
  GIFT_TIERS.find((t) => t.coins === coins) ?? GIFT_TIERS.filter((t) => t.orMore && coins >= t.coins).pop()
/** Animation d'attente : si personne n'a liké ni offert depuis IDLE_AFTER_MS, 1 à IDLE_MAX_MOBS monstres toutes les IDLE_EVERY_MS. */
const IDLE_AFTER_MS = 6000
const IDLE_EVERY_MS = 3000
const IDLE_MAX_MOBS = 5
const IDLE_ENEMY_CAP = 50

type Line = { id: number; text: string }
type Spawned = { total: number; byKind: Partial<Record<EnemyKind, number>> }

/** Fait apparaître `count` petits monstres au hasard (dans la limite du plafond) et compte ceux qui sont vraiment apparus, par type. */
function spawnMobs(count: number, name: string, cap?: number, kinds: EnemyKind[] = SMALL_MOBS): Spawned {
  const out: Spawned = { total: 0, byKind: {} }
  for (let i = 0; i < count; i++) {
    const kind = kinds[Math.floor(Math.random() * kinds.length)]
    if (!gameBridge.current?.spawnLive(kind, name, cap)) continue
    out.total++
    out.byKind[kind] = (out.byKind[kind] ?? 0) + 1
  }
  return out
}

/** « 30 mobs (12 grunt, 10 runner, 8 jumper) » */
function summary({ total, byKind }: Spawned): string {
  const kinds = Object.entries(byKind).map(([kind, n]) => `${n} ${kind}`)
  return `${total} mob${total === 1 ? '' : 's'}${total > 0 ? ` (${kinds.join(', ')})` : ''}`
}

function describe(e: LiveEvent): string | null {
  switch (e.type) {
    case 'gift':
      return `🎁 ${e.user.name} just gave a gift worth ${e.diamonds}${e.count > 1 ? ` × ${e.count}` : ''} coin${e.diamonds * e.count > 1 ? 's' : ''}`
    case 'like':
      return `❤ ${e.user.name} · ${e.count} like${e.count > 1 ? 's' : ''}`
    case 'chat':
      return `💬 ${e.user.name} : ${e.comment}`
    case 'follow':
      return `➕ ${e.user.name} s'abonne`
    case 'share':
      return `↗ ${e.user.name} partage`
    case 'join':
      return null
    case 'status':
      return null
  }
}

/** Prototype du mode live : connecte le jeu au live, affiche l'état et les derniers events. */
export function LiveOverlay(): React.JSX.Element | null {
  const [status, setStatus] = useState<string>('connexion…')
  const [lines, setLines] = useState<Line[]>([])

  useEffect(() => {
    const api = window.api?.live
    if (!api) return
    let n = 0
    // Compteur de likes propre à chaque spectateur (clé : @pseudo unique).
    const likes = new Map<string, number>()
    // Pas de vagues en mode live : on active dès que la partie existe.
    let enabled = false
    let lastActivity = Date.now()
    const enable = (): void => {
      if (enabled || !gameBridge.current) return
      gameBridge.current.enableLive()
      enabled = true
    }
    enable()
    // Sans spectateur actif, quelques monstres anonymes passent le temps.
    const idle = window.setInterval(() => {
      enable()
      if (!enabled || Date.now() - lastActivity < IDLE_AFTER_MS) return
      const n = 1 + Math.floor(Math.random() * IDLE_MAX_MOBS)
      for (let i = 0; i < n; i++) gameBridge.current?.spawnLive(SMALL_MOBS[Math.floor(Math.random() * SMALL_MOBS.length)], undefined, IDLE_ENEMY_CAP)
    }, IDLE_EVERY_MS)
    const off = api.onEvent((e) => {
      const tier = e.type === 'gift' ? tierOf(e.diamonds) : undefined
      if (e.type === 'gift' && tier) {
        lastActivity = Date.now()
        const mobs = Math.min(tier.max, tier.perGift * e.count)
        const spawned = spawnMobs(mobs, e.user.name, GIFT_ENEMY_CAP, tier.kinds)
        const times = e.count > 1 ? ` × ${e.count}` : ''
        gameBridge.current?.announceLive(`🎁 ${e.user.name}`, `${e.diamonds}-coin gift${times}`, `${tier.perGift}${times} ${tier.noun} incoming!`, tier.color)
        const text = `👾 ${e.user.name} spawned ${tier.perGift}${times} ${tier.noun}${spawned.total < mobs ? ` (${spawned.total} fit on screen)` : ''}`
        setLines((l) => [...l.slice(-(KEEP - 1)), { id: n++, text }])
      }
      if (e.type === 'like' || e.type === 'gift') lastActivity = Date.now()
      if (e.type === 'status') {
        setStatus(e.status === 'connected' ? 'connecté' : e.status === 'connecting' ? 'connexion…' : `déconnecté${e.detail ? ` · ${e.detail}` : ''}`)
        return
      }
      if (e.type === 'like') {
        // Chaque spectateur cumule ses propres likes : un petit monstre à son nom tous les LIKES_PER_MOB likes.
        const total = (likes.get(e.user.id) ?? 0) + e.count
        const earned = Math.floor(total / LIKES_PER_MOB)
        likes.set(e.user.id, total - earned * LIKES_PER_MOB)
        const mobs = Math.min(MAX_MOBS_PER_EVENT, earned)
        const spawned = spawnMobs(mobs, e.user.name)
        if (spawned.total > 0) setLines((l) => [...l.slice(-(KEEP - 1)), { id: n++, text: `👾 ${e.user.name} spawned ${summary(spawned)}` }])
      }
      const text = describe(e)
      if (text) setLines((l) => [...l.slice(-(KEEP - 1)), { id: n++, text }])
    })
    void api.connect(LIVE_USERNAME)
    return () => {
      window.clearInterval(idle)
      off()
      void api.disconnect()
    }
  }, [])

  if (!window.api?.live) return null
  return (
    <aside className="live-overlay" aria-live="polite">
      <header>
        <b>LIVE</b> @{LIVE_USERNAME} <span className="dim">· {status}</span>
      </header>
      {lines.map((l) => (
        <p key={l.id}>{l.text}</p>
      ))}
    </aside>
  )
}
