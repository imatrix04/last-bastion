import { COIN_FACETS, COIN_OUTLINE } from '../game/coin'

/** Pièce d'or low-poly ; sa taille suit la police (classe `coin`). */
export function Coin(): React.JSX.Element {
  return (
    <svg className="coin" viewBox="-11 -11 22 22" aria-hidden="true">
      <polygon points={COIN_OUTLINE.join(' ')} fill="#3d2604" />
      {COIN_FACETS.map((f, i) => (
        <polygon key={i} points={f.points.join(' ')} fill={f.color} />
      ))}
    </svg>
  )
}
