// The scenarios of the portal's spec, seen in a real browser on the real image. ../try test starts everything.
// It works against any portal with this data: the stand-ins only have to be told which moment of the story it is.
import assert from 'node:assert/strict'
import { connect } from 'node:net'
import { after, test } from 'node:test'
import { company, map } from '../stand-in/company.ts'
import { browser, type Page } from './browser.ts'

const port = process.env.PORT ?? '7090'
const site = `http://portal.pavedroads.localhost:${port}`
const refunds = '/catalog/pavedroads/system/refunds'
const payouts = '/catalog/pavedroads/system/payouts'
const signedIn = new Map<string, Page>()

let now = 'morning'
const moment = (name: string) => {
  now = name
  return fetch(`http://api.pavedroads.localhost:${port}/stand-in?moment=${name}`)
}
const inOneLine = (text: string) => text.replace(/\s+/g, ' ')
const callsToPave = (page: Page) => page.asked.filter(call => call.includes('/api/proxy/pave'))

async function as(person: string): Promise<Page> {
  const known = signedIn.get(person)
  if (known) return known
  const page = await browser()
  await page.open(site)
  await page.sees(/sign in/i)
  await page.click('Sign In')
  await page.sees('Who are you?')
  await page.click(person)
  // The first page is there once all that it asked is answered. Otherwise its calls would count for the next page.
  await page.sees(/Nothing waits for you|Look, and say yes or no/)
  await page.sees(/What it does|No app yet/)
  signedIn.set(person, page)
  return page
}

/** Opens a page, waits for the words, and gives all its text in one line. One call to Pave has to fill a page. Its picture is kept. */
async function look(person: string, path: string, words: string | RegExp): Promise<string> {
  const page = await as(person)
  page.asked.length = 0
  await page.open(site + path)
  const text = inOneLine(await page.sees(words))
  assert.equal(callsToPave(page).length, 1, `one call for ${path}, not ${callsToPave(page).join(', ')}`)
  assert.doesNotMatch(text, /undefined|NaN|\[object|Invalid Date|went wrong|not known\b/i, path)
  await page.picture(`/pictures/${now}-${person.split(' ')[0].toLowerCase()}-${path.replace('/catalog/pavedroads/', '').replace(/\W+/g, '-').replace(/^-/, '')}.png`)
  return text
}
const has = (text: string, ...words: string[]) => { for (const w of words) assert.ok(text.includes(w), `"${w}" is missing in: ${text}`) }

after(() => { for (const page of signedIn.values()) page.close() })

test('refunds is eight minutes old', async () => {
  await moment('first-minutes')
  has(await look('Leila Haddad', refunds, 'Runs now'), 'development v1.0.0', 'production waits for the first release', 'Calls a minute, last 24 hours Waits for the first call')
  // No other page of it may look empty or broken either.
  has(await look('Leila Haddad', `${refunds}/cost`, 'What costs how much'), '£14 a month', 'Waits for the end of its first month')
  has(await look('Leila Haddad', `${refunds}/objectives`, 'On call now'), 'goal 99.9% Waits for the first call')
  has(await look('Leila Haddad', `${refunds}/releases`, 'Next version'), 'v1.0.0', 'Waits for the first release')
  has(await look('Leila Haddad', `${refunds}/security`, 'Porthos says'), 'Waits for the first version in staging')
  has(await look('Leila Haddad', `${refunds}/why`, 'Run records'), 'Leila Haddad, 4 March 2027, with pave', 'R-1042')
  has(await look('Leila Haddad', '/teams/checkout', 'The morning list'), 'Nothing waits.', 'refunds waits for the first release')
})

test('The first page says what waits for this person, and leads to their apps', async () => {
  await moment('morning')
  const page = await as('Marta Nowak')
  await page.open(site)
  await page.sees('Chloe Dubois asks to give payouts v1.4.0')
  const text = inOneLine(await page.sees('Apps of the others'))
  has(text, 'Marta Nowak', 'approver in Settlement', 'Chloe Dubois asks to give payouts v1.4.0 to every customer, since 16:20 on 13 September 2027')
  assert.match(text, /Apps of your team.*ledger.*payouts.*Apps of the others.*refunds/)
  assert.equal(await page.run(`[...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Look, and say yes or no').href`), `http://approve.pavedroads.localhost:${port}/requests/R-1090`)
  await page.picture('/pictures/morning-marta-home.png')
  await (await as('Leila Haddad')).open(site)
  has(await (await as('Leila Haddad')).sees('Nothing waits for you'), 'engineer in Checkout')
})

test('The catalogue opens and lists the apps', async () => {
  // It links to the page Create. Without one it showed "No path for routeRef" and nothing else.
  const page = await as('Leila Haddad')
  page.complaints.length = 0
  await page.open(`${site}/catalog`)
  const text = inOneLine(await page.sees('refunds'))
  assert.doesNotMatch(text, /No path for|Error/)
  has(text, 'ledger', 'payments')
  assert.deepEqual(page.complaints, [])
  await page.picture('/pictures/morning-leila-catalog.png')
  await page.open(`${site}/create`)
  has(inOneLine(await page.sees('pave app create NAME')), 'its repository product-api-NAME, build, pages and rules, in minutes')
})

test('An app has a page from its first minute, before it runs anywhere', async () => {
  await moment('first-minutes')
  has(await look('Leila Haddad', '/apps/letters', 'Under way'), 'It runs nowhere yet', 'New app: Waits for the repository', 'This usually takes 10 minutes', 'R-1043', 'development waits for the first version')
  // The same address of an app that runs leads to its page, and to the right tab of it.
  const page = await as('Leila Haddad')
  await page.open(`${site}/apps/refunds/why`)
  await page.sees('Run records')
  assert.equal(await page.run('location.pathname'), `${refunds}/why`)
  // The name of its repository leads there too.
  await page.open(`${site}/apps/product-api-refunds`)
  await page.sees('Gives a customer their money back')
  assert.equal(await page.run('location.pathname'), refunds)
  // Nobody asked for this one, so the page promises nothing about it.
  await page.open(`${site}/apps/nobody`)
  assert.doesNotMatch(inOneLine(await page.sees('no app called nobody')), /runs nowhere yet/)
  await moment('morning')
})

test('A run record is found by its number', async () => {
  const page = await as('Marta Nowak')
  await page.open(`${site}/records`)
  await page.sees('Which one?')
  await page.run(`document.querySelector('main input[type=text], article input[type=text]').focus()`)
  await page.type('r-1090')
  await page.click('Open')
  await page.sees('What happened')
  assert.equal(await page.run('location.pathname'), '/records/R-1090')
})

test('Without a mouse: past the menu with the first key, and the focus is always seen', async () => {
  const page = await as('Leila Haddad')
  await page.open(site)
  await page.sees('Apps of the others')
  const focus = () => page.run(`(e => [(e.getAttribute('aria-label') || e.innerText || e.tagName).trim(), getComputedStyle(e).outlineStyle, Math.round(e.getBoundingClientRect().top) >= 0].join(' | '))(document.activeElement)`)
  await page.key('Tab')
  assert.equal(await focus(), 'Go to the page | solid | true')
  await page.key('Enter')
  await page.key('Tab')
  const first = String(await focus())
  assert.match(first, /solid \| true$/)
  assert.doesNotMatch(first, /home|Search|Catalog/i, 'the menu was not passed')
  await page.open(site)
  await page.sees('Apps of the others')
  for (let n = 0; n < 12; n++) { await page.key('Tab'); assert.match(String(await focus()), /solid \| true$/) }
})

test('The map gives every way its two boxes, also when nobody knows the app', async () => {
  await moment('first-minutes')
  const text = await look('Leila Haddad', '/map', 'The same as a list')
  has(text, 'Runs, but nobody asked for it with pave')
  const boxes = await (await as('Leila Haddad')).run(`(async () => {
    const svg = () => document.querySelector('svg#dependency-graph')
    while (!svg() || getComputedStyle(svg().parentElement).visibility !== 'visible') await new Promise(done => setTimeout(done, 100))
    return [...svg().querySelectorAll('[role=link]')].map(box => [...box.querySelectorAll('text')].map(t => t.textContent).join(' ')).join(', ')
  })()`)
  has(boxes, 'practice-caller no owner', 'practice-app no owner', 'refunds Checkout')
  await moment('morning')
})

test('Owen looks at refunds', async () => {
  await moment('morning')
  const text = await look('Owen Price', refunds, 'Runs now')
  has(text, 'production v1.2.0 staging v1.2.0 development v1.2.0', '99.98% goal 99.9%', '310 ms goal 500 ms', '£38 a month', 'Ready. Looked at 06:00 today')
  has(text, 'v1.2.0, yesterday. Asked by Owen Price, approved by Sofia Marques', 'Card processor 5,210 2 £11', 'when it fails', 'code', '57,600 answered', '10 failed')
})

test('What somebody can set: how the portal looks, and nothing about rights', async () => {
  await moment('morning')
  const text = await look('Leila Haddad', '/settings', 'How it looks')
  has(text, 'Leila Haddad leila-haddad', 'Checkout engineer', 'Light', 'Dark', 'Like my computer', 'Keep the menu open')
  assert.doesNotMatch(text, /Entit|Access Control|Git revision/i)
  const leila = await as('Leila Haddad'), ground = () => leila.run(`getComputedStyle(document.body).backgroundColor`), before = await ground()
  await leila.click('Dark')
  await new Promise(done => setTimeout(done, 500))
  assert.notEqual(await ground(), before, 'it changes at once')
  await leila.click('Like my computer')
})

test('Owen asks which version runs where, and since when', async () => {
  await moment('morning')
  const text = await look('Owen Price', `${refunds}/deploy`, 'Staging')
  has(text, 'Development v1.2.0 Runs well since 14:10 yesterday.', 'Staging v1.2.0', 'Production v1.2.0', 'pave release promote refunds', 'pave release rollback refunds')
  assert.doesNotMatch(text, /Promoted|Set up|Configure/, 'no button that nobody may press')
  has(await look('Owen Price', '/catalog/pavedroads/component/refunds-api/environments', 'Staging'), 'All parts of refunds have the same version.')
  await moment('half-way')
  has(await look('Owen Price', `${refunds}/deploy`, 'Production'), 'v1.1.0 50 of 100 calls', 'v1.2.1 50 of 100 calls')
  await moment('morning')
})

test('What refunds costs', async () => {
  has(await look('Leila Haddad', `${refunds}/cost`, 'What costs how much'), '£38 a month running £23 database £9 shared £6', '£126 of £400 a month')
})

test('After the night of INC-209', async () => {
  await moment('after-the-night')
  const text = await look('Sofia Marques', `${refunds}/releases`, 'Versions')
  assert.match(text, /v1\.2\.0 .{0,60}Pre-release .*taken back at 03:12 by Chloe Dubois, INC-209, R-1093.*v1\.1\.0 .{0,60}Latest/)
  has(await look('Sofia Marques', `${refunds}/objectives`, 'Alarms'), '4 in 100 calls failed since 02:36', 'INC-209')
  has(await look('Sofia Marques', refunds, 'Runs now'), 'production v1.1.0 staging v1.2.0')
})

test('v1.2.0 comes back at night', async () => {
  // Owen and Sofia get this address in a letter and in a comment.
  await moment('after-the-night')
  const text = await look('Owen Price', '/records/R-1093', 'What happened')
  has(text, 'Rollback: refunds', 'Done 03:12 on 15 September 2027', 'Asked Chloe Dubois', 'refunds from v1.2.0 back to v1.1.0', 'every call goes to v1.1.0 again')
  await (await as('Owen Price')).click('INC-209')
  await (await as('Owen Price')).sees('4 in 100 calls failed since 02:36')
  has(await look('Ines Carvalho', '/records/R-1093', 'Security and the auditor'), 'Only Checkout, Security and the auditor read R-1093.')
})

test('A run record that waits for a yes leads to the page for it', async () => {
  await moment('morning')
  has(await look('Marta Nowak', '/records/R-1090', 'What happened'), 'Open Waits for a yes from Marta or Ravi', 'api: copies: 2 to 3')
  const link = await (await as('Marta Nowak')).run(`[...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Open the page for the yes').href`)
  assert.equal(link, `http://approve.pavedroads.localhost:${port}/requests/R-1090`)
})

test('On a phone every answer of a table is seen, with its head in front of it', async () => {
  await moment('half-way')
  const page = await as('Owen Price'), phone = (width: number, height: number) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 })
  await phone(390, 844)
  try {
    page.size.width = 390
    await page.open(`${site}${refunds}/releases`)
    await page.sees('What is new')
    const cells = await page.run(`[...document.querySelectorAll('article tbody td')].filter(td => td.offsetParent).map(td => ({ head: getComputedStyle(td, '::before').content, over: Math.round(td.getBoundingClientRect().right - innerWidth) }))`) as { head: string; over: number }[]
    assert.ok(cells.some(cell => cell.head === 'attr(data-head)' || /Its calls/.test(cell.head)), JSON.stringify(cells.slice(0, 8)))
    assert.deepEqual(cells.filter(cell => cell.over > 0), [], 'nothing hangs over the edge')
    await page.picture('/pictures/half-way-owen-releases-phone.png')
  } finally {
    page.size.width = 1440
    await phone(1440, 900)
  }
})

test('v1.2.1 gets half of the calls', async () => {
  await moment('half-way')
  has(await look('Owen Price', refunds, 'Runs now'), 'Waits for 10 minutes of real calls, since 16:42 today.', 'Run record R-1096.', 'v1.1.0 50%', 'v1.2.1 50%')
  has(await look('Owen Price', '/catalog/pavedroads/component/refunds-api', 'Runs now'), 'v1.1.0 50%', 'v1.2.1 50%')
  await moment('morning')
})

test('Ines opens refunds', async () => {
  await moment('morning')
  const no = 'Logs of refunds are for Checkout and who is on call'
  assert.ok((await look('Ines Carvalho', `${refunds}/logs`, no)).endsWith(no), 'nothing more than the sentence')
  assert.ok((await look('Ines Carvalho', '/catalog/pavedroads/component/refunds-api/runtime-logs', no)).endsWith(no))
  // OpenRiti would send this person to "your administrator". There is none, so the page says whom these are for.
  for (const [what, tab] of [['Metrics', `${refunds}/metrics`], ['Traces', `${refunds}/traces`], ['Metrics', '/catalog/pavedroads/component/refunds-api/metrics']]) {
    const said = no.replace('Logs', what)
    assert.ok((await look('Ines Carvalho', tab, said)).endsWith(said), tab)
  }
  // Everybody may read the rest, and what is open elsewhere stays with its team.
  has(await look('Ines Carvalho', refunds, 'Runs now'), '£38')
  has(await look('Ines Carvalho', `${payouts}/security`, 'Porthos says'), 'What is open in payouts is for Settlement and Security')
})

test("OpenRiti's own tabs stay as they are", async () => {
  const page = await as('Chloe Dubois')
  await page.open(site + refunds)
  const tabs = inOneLine(await page.sees('Runs now')).match(/OVERVIEW.*?WHY/)?.[0]
  assert.equal(tabs, 'OVERVIEW DEPLOY LOGS METRICS TRACES COST OBJECTIVES RELEASES SECURITY WHY')
  page.complaints.length = 0
  for (const tab of ['Deploy', 'Logs', 'Metrics', 'Traces']) {
    await page.click(tab)
    await new Promise(done => setTimeout(done, 1500))
    assert.doesNotMatch(await page.text(), /are for Checkout|something went wrong|Error:/i, tab)
  }
  assert.deepEqual(page.complaints, [])
})

test("Nobody is offered in OpenRiti's own pages what only Pave may do", async () => {
  const page = await as('Chloe Dubois')
  await page.open(site + refunds)
  await page.sees('Runs now')
  await page.run(`document.querySelector('header button[aria-haspopup]').click()`)
  assert.doesNotMatch(await page.sees('Copy URL'), /Delete/)
})

test('Nobody adds a source to the catalogue or starts a form, and the server makes no documentation', async () => {
  // Sources and documentation are switched off in portal.patch. A new version of Backstage could call these settings otherwise, and no page would show it.
  const page = await as('Leila Haddad')
  const ask = (method: string, path: string, body?: object): Promise<string> => page.run(`(async () => {
    const { backstageIdentity } = await (await fetch('/api/auth/openriti-auth/refresh?optional&env=development', { headers: { 'x-requested-with': 'XMLHttpRequest' } })).json()
    const headers = { authorization: 'Bearer ' + backstageIdentity.token, 'content-type': 'application/json' }
    const answer = await fetch('${path}', { method: '${method}', headers, body: ${JSON.stringify(body && JSON.stringify(body))} })
    return answer.status + ' ' + await answer.text()
  })()`)
  const source = { type: 'url', target: 'https://github.com/pavedroads/platform-cli/blob/main/catalog-info.yaml' }
  assert.match(await ask('POST', '/api/catalog/locations', source), /^403 /)
  assert.match(await ask('POST', '/api/catalog/locations?dryRun=true', source), /^400 .*No processor was able to handle reading/)
  assert.match(await ask('POST', '/api/scaffolder/v2/dry-run', { template: {}, values: {}, directoryContents: [] }), /^403 /)
  assert.equal(await ask('GET', '/api/techdocs/sync/pavedroads/component/refunds-api'), '200 event: finish\ndata: {"updated":false}\n\n')
})

test('An app is called an app, and our organisation an organisation, also in the pages of OpenRiti', async () => {
  const page = await as('Leila Haddad')
  await page.open(site + refunds)
  const text = inOneLine(await page.sees('Runs now'))
  has(text, 'organisations / pavedroads', 'apps / refunds')
  assert.doesNotMatch(text, /Project|Namespace/i)
  await page.open(`${site}/catalog`)
  await page.sees('refunds')
  assert.doesNotMatch(await page.text(), /Project|Namespace/)
})

test('The search finds an app by its name and by what it does, also when the portal has just started', async () => {
  const page = await as('Leila Haddad')
  // A round each minute. The first one may have come before the catalogue was full.
  for (const [words, app] of [['refunds', 'refunds'], ['money', 'refunds']]) {
    let found = ''
    for (let tries = 0; tries < 8 && !found.includes(app); tries++) {
      if (tries) await new Promise(done => setTimeout(done, 10_000))
      await page.open(`${site}/search?query=${words}`)
      found = inOneLine(await page.run(`new Promise(done => setTimeout(() => done((document.querySelector('article') ?? document.body).innerText), 2500))`))
    }
    has(found, app)
  }
})

test('An address that leads nowhere says so, and leads on', async () => {
  const page = await as('Leila Haddad')
  await page.open(`${site}/nothing-here`)
  has(inOneLine(await page.sees('There is no page here')), '/nothing-here', 'Home · Catalog · Teams · Run records')
})

test("Marta's morning", async () => {
  const text = await look('Marta Nowak', '/teams/settlement', 'The morning list')
  has(text, '£392 of £400', 'payouts v1.4.0 waits for Marta Nowak or Ravi Shah', 'ledger: a message failed five times', 'an update waited 14 days', 'SEC-04, last day 17 September 2027')
  const link = await (await as('Marta Nowak')).run(`[...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Open the page for the yes').href`)
  assert.equal(link, `http://approve.pavedroads.localhost:${port}/requests/R-1090`, 'the yes is given there, never here')
  has(await look('Ines Carvalho', '/teams/settlement', 'The morning list'), 'Only Settlement sees what waits for its yes', 'Only Settlement sees its morning list')
})

test('A message that was put aside is sent again, or dropped with a reason', async () => {
  const text = async (page: Page) => inOneLine(await page.text())
  await look('Amara Mensah', '/teams/settlement', 'failed five times')
  const amara = await as('Amara Mensah')
  await amara.click('Send again')
  await amara.sees('Only Settlement and who is on call may do that')
  await look('Marta Nowak', '/teams/settlement', 'failed five times')
  const marta = await as('Marta Nowak')
  await marta.click('Send again')
  await marta.sees(/Sent again\. Run record R-\d+\./)
  await look('Marta Nowak', '/teams/settlement', 'failed five times')
  await marta.click('Drop')
  await marta.click('Drop it')
  assert.doesNotMatch(await text(marta), /Dropped/, 'not without a reason')
  await marta.type('The payment was cancelled')
  await marta.click('Drop it')
  await marta.sees(/Dropped\. Run record R-\d+\./)
})

test('Before payments changes', async () => {
  const text = await look('Leila Haddad', '/map?app=payments', 'The ways of payments')
  has(text, 'merchant-app and refunds call payments. payments calls ledger and card processor.')
  const boxes = await (await as('Leila Haddad')).run(`[...document.querySelectorAll('svg [role=link]')].map(box => box.textContent)`)
  assert.equal(boxes.length, 5, `only its neighbours: ${boxes}`)
})

test('The map shows the ways of the five app files and no other', async () => {
  await look('Leila Haddad', '/map', 'The same as a list')
  const page = await as('Leila Haddad')
  const rows: string[][] = await page.run(`[...document.querySelectorAll('tbody tr')].map(row => [...row.children].map(cell => cell.innerText.trim()))`)
  const shown = rows.flatMap(([from, , calls]) => (calls === 'nobody' ? [] : calls.split(/, | and /).map(to => `${from.toLowerCase()} > ${to}`)))
  const plain = (name: string) => name.replace('partner/', '').replace('-', name.startsWith('partner/') ? ' ' : '-')
  assert.deepEqual(shown.sort(), map.ways.map(way => `${plain(way.from)} > ${plain(way.to)}`).sort())
  assert.equal(await page.run(`document.querySelectorAll('svg [data-testid=edge]').length`), map.ways.length, 'the drawing shows them too')
})

test('Each line of the map touches its own two boxes and no other, and no box leaves its card', async () => {
  // Such a line would look like a call that nobody agreed to.
  const page = await as('Leila Haddad')
  for (const chosen of ['', ...Object.keys(company), ...map.partners.map(partner => partner.name)]) {
    await page.open(`${site}/map${chosen && `?app=${encodeURIComponent(chosen)}`}`)
    await page.sees(chosen ? 'The ways of' : 'All apps and partners')
    const wrong = await page.run(`(async () => {
      const svg = () => document.querySelector('svg#dependency-graph')
      while (!svg() || getComputedStyle(svg().parentElement).visibility !== 'visible') await new Promise(done => setTimeout(done, 100))
      const place = element => element.getBoundingClientRect()
      const note = [...document.querySelectorAll('p')].find(p => p.innerText.includes('Choose an app'))
      const boxes = [...svg().querySelectorAll('[role=link]')].map(box => ({ name: box.getAttribute('aria-label'), at: place(box.querySelector('rect')) }))
      const outside = boxes.filter(({ at }) => at.top < place(note.parentElement).top || at.bottom > place(note).top || at.right > place(note.parentElement).right).map(box => box.name + ' outside')
      const inside = (point, { at }) => point.x > at.left + 4 && point.x < at.right - 4 && point.y > at.top + 4 && point.y < at.bottom - 4
      const near = (point, { at }) => point.x > at.left - 4 && point.x < at.right + 4 && point.y > at.top - 4 && point.y < at.bottom + 4
      return [...svg().querySelectorAll('[data-testid=edge]')].flatMap(line => {
        const points = Array.from({ length: 400 }, (_, i) => line.getPointAtLength(line.getTotalLength() * i / 399).matrixTransform(line.getScreenCTM()))
        const touched = boxes.filter(box => points.some(point => near(point, box))).map(box => box.name)
        return boxes.filter(box => points.some(point => inside(point, box))).map(box => 'a line behind ' + box.name)
          .concat(touched.length === 2 ? [] : ['one line touches ' + touched.join(', ')])
      }).concat(outside, boxes.length ? [] : ['no boxes'])
    })()`)
    assert.deepEqual(wrong, [], chosen || 'the whole map')
  }
})

test('Pave runs since today, and knows no figures yet', async () => {
  await moment('first-day')
  has(await look('Leila Haddad', refunds, 'Runs now'), 'v1.2.0 gets 10 of 100 calls. Run record R-1088.', 'Waits for the figures of this app', 'Card processor not counted yet', '£38 a month')
  assert.doesNotMatch(await look('Leila Haddad', refunds, 'Partners, last 24 hours'), /Cost a month/, 'a column in which no partner has a figure')
  has(await look('Leila Haddad', '/catalog/pavedroads/component/refunds-api', 'Runs now'), 'No figures yet')
  has(await look('Leila Haddad', `${refunds}/cost`, 'What costs how much'), 'Agents, this month No figures yet')
  has(await look('Leila Haddad', `${refunds}/objectives`, 'On call now'), 'goal 99.9% Waits for the first call', 'No goal in app.yaml yet.', 'On call now Chloe Dubois In development')
  has(await look('Leila Haddad', `${refunds}/security`, 'Porthos says'), 'Ready Looked at 09:00 today.', 'Waits for the first look of Porthos')
  has(await look('Leila Haddad', `${refunds}/why`, 'Run records'), 'Asked before Pave', 'Run records none')
  has(await look('Leila Haddad', '/teams/checkout', 'The morning list'), 'v1.2.0 no figures yet', 'back on 20 September 2027, not on GitHub yet')
  const link = async () => (await as('Marta Nowak')).run(`[...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Open the page for the yes')?.href`)
  await look('Marta Nowak', '/records/R-1090', 'What happened')
  assert.equal(await link(), `http://approve.pavedroads.localhost:${port}/requests/R-1090`)
  await look('Owen Price', '/records/R-1093', 'What happened')
})

test('A page says nothing that Pave did not say', async () => {
  await moment('first-day')
  const page = await as('Leila Haddad')
  await page.open(`${site}${refunds}/releases`)
  const text = inOneLine(await page.sees('Its calls'))
  has(text, 'v1.3.0 minor Runs in staging. Versions', 'Owen Price wrote it. Asked by Owen Price, approved by Sofia Marques.', 'Who asked is not known. not known 100% none')
  assert.doesNotMatch(text, /else read|second person|went wrong/)
})

test('A map with one way does not fill the page', async () => {
  await moment('first-day')
  has(await look('Leila Haddad', '/map', 'yet, and they call nobody'), 'Nobody calls ledger, payouts, merchant-app,')
  const high = `(async () => {
    const boxes = () => [...document.querySelectorAll('svg#dependency-graph [role=link] rect')]
    while (!boxes().length || getComputedStyle(document.querySelector('svg#dependency-graph').parentElement).visibility !== 'visible') await new Promise(done => setTimeout(done, 100))
    return boxes().map(box => Math.round(box.getBoundingClientRect().height))
  })()`
  const boxes: number[] = await (await as('Leila Haddad')).run(high)
  assert.ok(boxes.length === 2 && boxes.every(box => box < 90), `boxes of ${boxes.join(' and ')} pixels`)
  const alone = await look('Leila Haddad', '/map?app=payouts', 'The ways of payouts')
  has(alone, 'Nobody calls payouts. payouts calls nobody.')
  assert.doesNotMatch(alone, /Choose an app/)
  await moment('morning')
})

test('The figures of production stop', async () => {
  await moment('figures-stop')
  has(await look('Owen Price', refunds, 'Runs now'), '41 calls a minute at 14:05. No newer figures. Platform knows: INC-214')
  has(await look('Owen Price', `${refunds}/objectives`, 'On call now'), 'Figures at 14:05. No newer figures. Platform knows: INC-214')
})

test('Pave does not answer', async () => {
  await moment('morning')
  await look('Owen Price', refunds, 'Runs now')
  await moment('down')
  const page = await as('Owen Price')
  await page.click('Cost')
  has(inOneLine(await page.sees('Platform is on it')), 'OpenRiti does not answer. It is not you.', 'Not yet: the figures of your apps', 'INC-212')
  await page.click('Overview')
  has(inOneLine(await page.sees('These are its figures')), 'These are its figures of 09:00 on 14 September 2027.', '99.98%', '£38')
  await moment('morning')
})

test('Six weeks to go', async () => {
  const text = await look('Priya Nair', '/images', 'Bases')
  has(text, 'java-25 Runs a program written in Java 25 30 September 2027, in 16 days a guess java-25-debian-14 Settlement: ledger, payouts')
})

test('Chloe asks for Python', async () => {
  const text = await look('Chloe Dubois', '/images', 'turned down')
  has(text, "Python One had old open flaws, and our scanner can't read the other type custom on debian-13", 'Send a wish')
})

test('Only Security reads what an alarm for Security is about', async () => {
  has(await look('Marta Nowak', `${payouts}/objectives`, 'Alarms'), 'This alarm is for Security', 'INC-203')
  has(await look('Amara Mensah', `${payouts}/objectives`, 'Alarms'), 'the key for the bank was read from an unknown place')
})

test('The auditor sees what is open, but no logs', async () => {
  has(await look('The auditor', `${payouts}/security`, 'Porthos says'), 'SEC-04')
  assert.match(await look('The auditor', `${refunds}/logs`, 'Logs of refunds'), /who is on call$/)
})

test('A quiet connection stays open: the next question on it gets its answer, also after more than five seconds', async () => {
  // Straight to the portal, as the gateway asks it. The door of the stand-ins would hide who closes the connection.
  const line = connect(7007, '127.0.0.1').on('error', () => {}), closed = new Promise<string>(done => line.once('close', () => done('the portal closed the connection')))
  const ask = () => Promise.race([closed, new Promise<string>(done => { line.once('data', part => done(String(part))).write('GET /.backstage/health/v1/readiness HTTP/1.1\r\nhost: portal\r\n\r\n') })])
  assert.match(await ask(), /^HTTP\/1\.1 200/)
  await new Promise(done => setTimeout(done, 7_000))
  assert.match(await ask(), /^HTTP\/1\.1 200/)
  line.destroy()
})

test('The portal adds no pass of its own, and lets through only what our pages need', async () => {
  const send = (path: string, method = 'GET', headers = {}) => fetch(`${site}/api/proxy${path}`, { method, headers })
  const stranger = await send('/pave/v1/apps')
  assert.equal(stranger.status, 401, 'without the pass of a person Pave says no, not the portal yes')
  assert.equal((await stranger.json() as any).message, 'Your sign-in has ended.')
  for (const path of ['/pave/v1/releases', '/pave/v1/apps/refunds/rollback']) assert.equal((await send(path, 'POST')).status, 404, `${path} is closed`)
  assert.equal((await send('/pave-messages/ledger-41/again', 'POST')).status, 401)
})
