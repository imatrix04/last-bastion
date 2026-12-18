import { useT } from '../i18n'
import { useStore } from '../store'
import { STAT } from '../game/runstats'

export function PauseOverlay(): React.JSX.Element {
  const t = useT()
  const resume = useStore((s) => s.resume)
  const toMenu = useStore((s) => s.toMenu)
  const mode = useStore((s) => s.mode)

  return (
    <div className="screen overlay">
      <div className="panel small">
        <h2>{mode === 'local' ? t('pause.title') : t('pause.onlineTitle')}</h2>
        {mode !== 'local' && <p className="hint">{t('pause.onlineHint')}</p>}
        <div className="buttons column">
          <button className="primary" onClick={resume}>
            {t('pause.resume')}
          </button>
          <button onClick={toMenu}>{mode === 'local' ? t('pause.toMenu') : t('pause.leave')}</button>
        </div>
      </div>
    </div>
  )
}


const DMG_SOURCES = [
  { stat: STAT.dmgPlayer, key: 'over.dmg.player', color: '#7fe7ff' },
  { stat: STAT.dmgTurret, key: 'over.dmg.turret', color: '#ffd54a' },
  { stat: STAT.dmgTesla, key: 'over.dmg.tesla', color: '#b388ff' },
  { stat: STAT.dmgSpikes, key: 'over.dmg.spikes', color: '#a5d6a7' },
  { stat: STAT.dmgFire, key: 'over.dmg.fire', color: '#ff8a65' }
] as const

const fmtTime = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const fmtNum = (n: number): string => Math.round(n).toLocaleString()

/** Statistiques de fin de partie : répartition des dégâts infligés, puis les chiffres clés. */
function RunStats({ stats }: { stats: number[] }): React.JSX.Element {
  const t = useT()
  const total = DMG_SOURCES.reduce((n, d) => n + stats[d.stat], 0)
  const rows: [string, string][] = [
    [t('over.stat.time'), fmtTime(stats[STAT.time])],
    [t('over.stat.longest'), `${Math.round(stats[STAT.longestWave])} s`],
    [t('over.stat.built'), fmtNum(stats[STAT.built])],
    [t('over.stat.lost'), fmtNum(stats[STAT.lost])],
    [t('over.stat.earned'), fmtNum(stats[STAT.goldEarned])],
    [t('over.stat.spent'), fmtNum(stats[STAT.goldSpent])],
    [t('over.stat.baseDmg'), fmtNum(stats[STAT.baseDamage])],
    [t('over.stat.repairs'), fmtNum(stats[STAT.repairs])],
    [t('over.stat.chained'), fmtNum(stats[STAT.chained])],
    [t('over.stat.dmgTotal'), fmtNum(total)]
  ]
  return (
    <div className="run-stats">
      <h3>{t('over.dmg')}</h3>
      <div className="dmg-bar">
        {DMG_SOURCES.map((d) => (
          <i key={d.key} style={{ width: `${total > 0 ? (stats[d.stat] / total) * 100 : 0}%`, background: d.color }} />
        ))}
      </div>
      <div className="dmg-legend">
        {DMG_SOURCES.map((d) => (
          <span key={d.key}>
            <i style={{ background: d.color }} />
            {t(d.key)}
            <b>{total > 0 ? Math.round((stats[d.stat] / total) * 100) : 0} %</b>
          </span>
        ))}
      </div>
      <h3>{t('over.stats')}</h3>
      <div className="stat-grid">
        {rows.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
    </div>
  )
}

export function GameOverOverlay(): React.JSX.Element {
  const t = useT()
  const result = useStore((s) => s.result)
  const restart = useStore((s) => s.restart)
  const toMenu = useStore((s) => s.toMenu)
  const bestWave = useStore((s) => s.bestWave)
  const mode = useStore((s) => s.mode)
  const openSkills = useStore((s) => s.openSkills)
  const total = useStore((s) => s.progress.points)

  const toSkills = (): void => {
    toMenu()
    openSkills()
  }

  return (
    <div className="screen overlay">
      <div className="panel small">
        <h2 className="danger">{t('over.title')}</h2>
        <div className="stats">
          <div>
            <b>{result?.wave ?? 0}</b>
            <span>{t('over.wave')}</span>
          </div>
          <div>
            <b>{result?.kills ?? 0}</b>
            <span>{t('over.kills')}</span>
          </div>
        </div>
        {result && (
          <div className="earn">
            <span className="total">{t('over.earned', { n: result.points })}</span>
            <span className="calc">
              {t('over.calc', { kills: Math.round(result.score.kills), waves: result.score.waves, mult: result.score.mult.toFixed(1), total })}
            </span>
          </div>
        )}
        {result && result.stats.length > 0 && <RunStats stats={result.stats} />}
        <p className="hint">{result?.newRecord ? t('over.newRecord') : t('over.record', { n: bestWave })}</p>
        <div className="buttons column">
          {mode === 'client' ? (
            <p className="waiting">{t('over.waitHost')}</p>
          ) : (
            <button className="primary" onClick={restart}>
              {t('over.replay')}
            </button>
          )}
          <button onClick={toSkills}>{t('over.skills')}</button>
          <button onClick={toMenu}>{mode === 'local' ? t('pause.toMenu') : t('pause.leave')}</button>
        </div>
      </div>
    </div>
  )
}
