// The lines of our starter code are JSON. A person reads: call, method GET, route /refunds/:id, status 200, ms 3.
import { plain, red } from './say.ts'

/** One line as words, the same on a laptop (`pave app run`) and from our clusters (`pave app logs`). The port is the one behind ours, so nobody needs it. A trace finds the same call in the other apps, so it stays where there are others. */
export function readable(line: string, { trace: shows = false } = {}): string {
  let said: Record<string, unknown>
  try { said = JSON.parse(line) } catch { return line }
  if (typeof said?.event !== 'string') return line
  const { event, level, time: _time, component: _component, trace, span: _span, port: _port, ...rest } = said
  const words = [event, ...Object.entries({ ...rest, ...(shows && trace !== undefined ? { trace } : {}) }).map(([name, value]) => `${name} ${value !== null && typeof value === 'object' ? JSON.stringify(value) : value}`)]
  const text = plain([...(level === 'warn' ? ['warning'] : []), ...words].join(', '))
  return level === 'error' ? red(shows ? `error: ${text}` : text) : text
}
