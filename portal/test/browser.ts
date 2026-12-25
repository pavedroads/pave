// A headless browser without a package: we start Chromium's shell and speak its own protocol over a WebSocket.
import { writeFileSync } from 'node:fs'

const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

export class Page {
  socket: WebSocket
  next = 1
  waiting = new Map<number, { done: (value: any) => void, fail: (error: Error) => void }>()
  asked: string[] = []
  complaints: string[] = []

  constructor(socket: WebSocket) {
    this.socket = socket
    socket.addEventListener('message', event => {
      const message = JSON.parse(String(event.data))
      if (message.id) {
        const waiting = this.waiting.get(message.id)
        this.waiting.delete(message.id)
        return message.error ? waiting?.fail(new Error(message.error.message)) : waiting?.done(message.result)
      }
      if (message.method === 'Network.requestWillBeSent') this.asked.push(`${message.params.request.method} ${message.params.request.url}`)
      if (message.method === 'Runtime.exceptionThrown') this.complaints.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') this.complaints.push(message.params.args.map((arg: any) => arg.value ?? arg.description ?? '').join(' '))
    })
  }

  send(method: string, params: object = {}): Promise<any> {
    const id = this.next++
    this.socket.send(JSON.stringify({ id, method, params }))
    return new Promise((done, fail) => this.waiting.set(id, { done, fail }))
  }

  async run(script: string): Promise<any> {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression: script, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  async open(address: string) {
    await this.send('Page.navigate', { url: address })
    await pause(300)
  }

  text(): Promise<string> { return this.run('document.body ? document.body.innerText : ""') }

  // Waits until the page says something, and tells what it said instead.
  async sees(words: string | RegExp, seconds = 20): Promise<string> {
    const end = Date.now() + seconds * 1000
    let text = ''
    while (Date.now() < end) {
      text = await this.text().catch(() => '')
      if (typeof words === 'string' ? text.includes(words) : words.test(text)) return text
      await pause(200)
    }
    throw new Error(`The page never said ${words}. It said:\n${text.slice(0, 1500)}`)
  }

  async click(words: string) {
    const found = await this.run(`(() => {
      const all = [...document.querySelectorAll('a, button, [role=tab], [role=button], [role=menuitem]')]
      const one = all.find(e => e.innerText.trim() === ${JSON.stringify(words)}) ?? all.find(e => e.innerText.trim().toLowerCase() === ${JSON.stringify(words.toLowerCase())})
      if (one) one.click()
      return Boolean(one)
    })()`)
    if (!found) throw new Error(`There is no "${words}" to click on`)
    await pause(300)
  }

  /** Types into the field that has the cursor. */
  async type(words: string) {
    await this.send('Input.insertText', { text: words })
    await pause(100)
  }

  /** Presses one key, as a person without a mouse does. */
  async key(key: 'Tab' | 'Enter') {
    const code = { Tab: 9, Enter: 13 }[key]
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' ? { text: '\r' } : {}) })
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code })
    await pause(100)
  }

  async picture(file: string, whole = true) {
    const height = whole ? await this.run('Math.max(document.body.scrollHeight, ...[...document.querySelectorAll("main, article")].map(e => e.scrollHeight + e.getBoundingClientRect().top))') : 900
    const { width = 1440 } = this.size
    await this.send('Emulation.setDeviceMetricsOverride', { width, height: Math.min(Math.max(900, Math.ceil(height)), 5000), deviceScaleFactor: 1, mobile: false })
    await pause(500)
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(file, Buffer.from(data, 'base64'))
    await this.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
  }
  size = { width: 1440 }

  close() { this.socket.close() }
}

export async function browser(port = 9222): Promise<Page> {
  const base = `http://127.0.0.1:${port}`
  for (let tries = 0; ; tries++) {
    try { await fetch(`${base}/json/version`); break } catch (error) { if (tries > 50) throw error; await pause(200) }
  }
  // A page of its own, without the cookies of the last one.
  const { webSocketDebuggerUrl } = await (await fetch(`${base}/json/version`)).json() as any
  const root = new WebSocket(webSocketDebuggerUrl)
  await new Promise(done => root.addEventListener('open', done))
  const ask = (method: string, params: object = {}) => new Promise<any>(done => {
    const id = Math.floor(Math.random() * 1e9)
    root.addEventListener('message', function listen(event) {
      const message = JSON.parse(String(event.data))
      if (message.id !== id) return
      root.removeEventListener('message', listen)
      done(message.result)
    })
    root.send(JSON.stringify({ id, method, params }))
  })
  const { browserContextId } = await ask('Target.createBrowserContext')
  const { targetId } = await ask('Target.createTarget', { url: 'about:blank', browserContextId })
  const socket = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetId}`)
  await new Promise(done => socket.addEventListener('open', done))
  root.close()
  const page = new Page(socket)
  await page.send('Page.enable')
  await page.send('Runtime.enable')
  await page.send('Network.enable')
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  return page
}
