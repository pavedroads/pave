import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import Typography from '@material-ui/core/Typography'
import { makeStyles } from '@material-ui/core/styles'
import type { Point, Time } from './answers'
import { clock, count, hours, noNewer, some } from './words'

const useStyles = makeStyles(theme => ({
  box: { position: 'relative', outlineOffset: 4 },
  grid: { stroke: theme.palette.divider, strokeWidth: 1 },
  label: { fill: theme.palette.text.secondary, fontSize: 12, fontVariantNumeric: 'tabular-nums' },
  line: { fill: 'none', stroke: theme.palette.primary.main, strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' },
  area: { fill: theme.palette.primary.main, opacity: 0.1 },
  failed: { fill: theme.palette.error.main, stroke: theme.palette.background.paper, strokeWidth: 2 },
  cross: { stroke: theme.palette.text.secondary, strokeWidth: 1 },
  dot: { fill: theme.palette.primary.main, stroke: theme.palette.background.paper, strokeWidth: 2 },
  tip: {
    position: 'absolute', top: 0, pointerEvents: 'none', padding: theme.spacing(0.5, 1), borderRadius: 4, whiteSpace: 'nowrap', fontSize: 13,
    background: theme.palette.background.paper, color: theme.palette.text.primary, border: `1px solid ${theme.palette.divider}`,
  },
  legend: { display: 'flex', flexWrap: 'wrap', gap: theme.spacing(0.5, 2.5), marginTop: theme.spacing(1), color: theme.palette.text.secondary, fontSize: 14 },
  key: { display: 'inline-block', width: 10, height: 10, borderRadius: 5, marginRight: 6, background: theme.palette.primary.main },
  keyFailed: { background: theme.palette.error.main },
  hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' },
}))

const high = 160
const left = 34
const top = 8
const bottom = 22

/** Round steps for the scale: 0, 25, 50, 75. */
function steps(most: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50].map(s => s * 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, most))) - 1)).find(s => most / s <= 4) ?? most
  return Array.from({ length: Math.max(1, Math.ceil(most / step)) + 1 }, (_, n) => n * step)
}

export function CallsChart({ calls, asOf }: {
  calls: { perMinute: number; answered: number; failed: number; points: Point[]; at?: Time; silent?: { turn: string; incident?: string } }
  asOf: Time
}) {
  const classes = useStyles()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [at, setAt] = useState<number>()

  useEffect(() => {
    if (!box.current) return undefined
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [])

  const { points } = calls
  const last = points.length - 1
  const scale = steps(Math.max(...points.map(p => p.perMinute), 1))
  const most = scale[scale.length - 1]
  const x = (n: number) => left + (last > 0 ? (n / last) * (width - left - 8) : 0)
  const y = (n: number) => top + (1 - n / most) * (high - top - bottom)
  const line = points.map((p, n) => `${n ? 'L' : 'M'}${x(n).toFixed(1)},${y(p.perMinute).toFixed(1)}`).join('')
  const nearest = (event: PointerEvent<SVGSVGElement>) => {
    const from = event.clientX - event.currentTarget.getBoundingClientRect().left
    setAt(Math.max(0, Math.min(last, Math.round(((from - left) / (width - left - 8)) * last))))
  }
  const step = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (by) setAt(Math.max(0, Math.min(last, (at ?? last) + by)))
  }
  const says = (p: Point) => `${count(p.perMinute)} a minute${p.failed ? `, ${count(p.failed)} failed` : ''}`

  return (
    <>
      {calls.silent && calls.at && <Typography gutterBottom><b>{some(calls.perMinute, 'call')} a minute</b> {noNewer(calls.at, asOf, calls.silent)}</Typography>}
      <div ref={box} className={classes.box}>
        {width > 0 && last > 0 && (
          <svg
            width={width} height={high} role="img" tabIndex={0} style={{ display: 'block' }}
            aria-label={`Calls a minute over 24 hours, ${count(calls.answered)} answered, ${count(calls.failed)} failed. Arrow keys read single points.`}
            onPointerMove={nearest} onPointerLeave={() => setAt(undefined)} onKeyDown={step} onBlur={() => setAt(undefined)}
          >
            {scale.map(n => (
              <g key={n}>
                <line className={classes.grid} x1={left} x2={width - 8} y1={y(n)} y2={y(n)} />
                <text className={classes.label} x={left - 8} y={y(n) + 4} textAnchor="end">{count(n)}</text>
              </g>
            ))}
            {hours(points).map(({ n, says: time }) => {
              const edge = n === 0 ? 'start' : n === last ? 'end' : undefined
              return edge || (x(n) > left + 16 && x(n) < width - 24) ? <text key={n} className={classes.label} x={x(n)} y={high - 4} textAnchor={edge ?? 'middle'}>{time}</text> : null
            })}
            <path className={classes.area} d={`${line}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} />
            <path className={classes.line} d={line} />
            {points.map((p, n) => (p.failed ? <circle key={p.at} className={classes.failed} cx={x(n)} cy={y(0)} r={4} /> : null))}
            {at !== undefined && <line className={classes.cross} x1={x(at)} x2={x(at)} y1={top} y2={y(0)} />}
            {at !== undefined && <circle className={classes.dot} cx={x(at)} cy={y(points[at].perMinute)} r={5} />}
          </svg>
        )}
        {at !== undefined && (
          <div className={classes.tip} role="status" style={at > last / 2 ? { right: width - x(at) + 8 } : { left: x(at) + 8 }}>
            <b>{says(points[at])}</b> at {clock(points[at].at)}
          </div>
        )}
        <table className={classes.hidden}>
          <tbody>{points.map(p => <tr key={p.at}><td>{clock(p.at)}</td><td>{says(p)}</td></tr>)}</tbody>
        </table>
      </div>
      <div className={classes.legend}>
        <span><i className={classes.key} />{count(calls.answered)} answered</span>
        <span><i className={`${classes.key} ${classes.keyFailed}`} />{count(calls.failed)} failed</span>
        {!calls.silent && <span>{count(calls.perMinute)} a minute now</span>}
      </div>
    </>
  )
}
