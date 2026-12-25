// One door for all stand-ins, sorted by name like the real one: portal., login., openriti., api. and approve.
import { createServer, request as call } from 'node:http'
import { openriti } from './openriti.ts'
import { pave } from './pave.ts'
import { signIn } from './sign-in.ts'

const port = Number(process.env.PORT ?? 7080)
const home = `pavedroads.localhost:${port}`
const login = signIn(`http://login.${home}/realms/pavedroads`)
const api = pave(login.check)

createServer(async (request, response) => {
  const [name] = (request.headers.host ?? '').split('.')
  const url = new URL(request.url ?? '/', `http://${request.headers.host}`)

  if (name === 'portal') {
    const passed = call({ host: '127.0.0.1', port: 7007, path: request.url, method: request.method, headers: request.headers }, answer => {
      response.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(response)
    })
    passed.on('error', () => { response.writeHead(502); response.end('The portal is not up yet.') })
    return request.pipe(passed)
  }

  let body = ''
  for await (const piece of request) body += piece
  if (process.env.SHOW_CALLS) console.log(name, request.method, url.pathname + url.search)
  if (name === 'login') return login.handle(request, response, url, body)
  if (name === 'openriti') return openriti(request, response, url, login.check((request.headers.authorization ?? '').replace(/^Bearer /, '')))
  if (name === 'api') return api(request, response, url)
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  response.end('<!doctype html><title>A yes</title><h1>The page for a yes</h1><p>A stand-in. The real one asks for your passkey.</p>')
}).listen(port, () => console.log(`stand-ins at http://portal.${home}, login., openriti., api. and approve.`))
