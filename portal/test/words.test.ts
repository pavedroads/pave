import assert from 'node:assert/strict'
import { test } from 'node:test'
import { about, askedBy, clock, count, date, day, duration, ending, goal, hours, isOurs, large, lastDay, list, moment, noNewer, percent, person, plain, pounds, program, sentence, shortMoment, since, takenBack, title, waiting, waits, wellIn, whoSays } from '../plugin/src/words.ts'

test('A promise that was not kept is never rounded up to one that was', () => {
  assert.equal(percent(99.982), '99.98%')
  assert.equal(percent(99.996), '99.99%')
  assert.equal(percent(100), '100%')
  assert.equal(goal({ what: 'answered', goal: 99.9, is: 99.8999 }).kept, false)
})

test('Money and numbers', () => {
  assert.equal(pounds(38), '£38')
  assert.equal(pounds(6.4), '£6.40')
  assert.equal(pounds(1500), '£1,500')
  assert.equal(count(57_600), '57,600')
})

test('Times are London time, in summer and in winter', () => {
  assert.equal(clock('2027-09-15T02:12:00Z'), '03:12')
  assert.equal(clock('2027-03-04T09:08:00Z'), '09:08')
})

test('Today and yesterday are counted from the day of the answer', () => {
  assert.equal(day('2027-09-13T23:30:00Z', '2027-09-14T08:00:00Z'), 'today')
  assert.equal(day('2027-09-13T13:10:00Z', '2027-09-14T08:00:00Z'), 'yesterday')
  assert.equal(moment('2027-09-06T13:40:00Z', '2027-09-14T08:00:00Z'), '14:40 on 6 September 2027')
  assert.equal(shortMoment('2027-09-15T02:12:00Z', '2027-09-15T08:00:00Z'), '03:12')
})

test('How long', () => {
  assert.equal(duration(310), '310 ms')
  assert.equal(duration(2_500), '2.5 s')
  assert.equal(duration(300_000), '5 minutes')
  assert.equal(duration(4_800_000), '1 hour 20 minutes')
})

test('A goal says what is left of it', () => {
  const calls = goal({ what: 'answered', goal: 99.9, is: 99.982, used: 311, allowed: 1728 })
  assert.deepEqual([calls.is, calls.goal, calls.left, calls.kept], ['99.98%', 'goal 99.9%', '311 of 1,728 allowed failures used', true])
  const slow = goal({ what: 'slowest', goal: 500, is: 620 })
  assert.deepEqual([slow.kept, slow.left], [false, '120 ms too slow'])
  assert.equal(goal({ what: 'slowest', goal: 500 }).is, undefined, 'no figure yet is not a figure')
})

test('The words of the spec', () => {
  const back = { at: '2027-09-15T02:12:00Z', by: 'Chloe Dubois', incident: 'INC-209', record: 'R-1093' }
  assert.equal(takenBack(back, '2027-09-15T08:00:00Z'), 'taken back at 03:12 by Chloe Dubois, INC-209, R-1093')
  assert.equal(noNewer('2027-09-20T13:05:00Z', '2027-09-20T13:20:00Z', { turn: 'Platform', incident: 'INC-214' }), 'at 14:05. No newer figures. Platform knows: INC-214')
})

test('An end counts to the last day of its month', () => {
  assert.equal(ending('2027-09', '2027-08-16T08:00:00Z'), '30 September 2027, in 45 days')
  assert.equal(ending('2027-09', '2027-09-30T08:00:00Z'), '30 September 2027, today')
  assert.equal(ending('2027-09', '2027-10-01T08:00:00Z'), '30 September 2027, over')
  assert.equal(ending('2028-08', '2027-09-14T08:00:00Z'), 'August 2028')
})

test('What Pave does not know breaks no page', () => {
  const asOf = '2027-09-14T08:00:00Z'
  for (const at of [undefined, '']) assert.deepEqual([moment(at, asOf), day(at, asOf), date(at), clock(at)], ['not known', 'not known', 'not known', 'not known'])
  assert.deepEqual([since('', asOf), count(undefined), pounds(undefined), askedBy({ asked: '' })], ['not known', 'not known', 'not known', ''])
})

test('What something waits for, and what is a sentence already', () => {
  assert.equal(waits('the database'), 'Waits for the database')
  assert.equal(waits('the check of pave-approval'), 'Waits for our own check')
  assert.equal(waits('v1.1.0 gets 10 of 100 calls'), 'v1.1.0 gets 10 of 100 calls')
  for (const said of ['GitHub asks us to wait until 06:40', 'GitHub does not answer', 'The store of figures does not answer']) assert.equal(waiting(said, '06:32 today'), `${said}. It goes on by itself after that.`)
  assert.equal(waits('the platform cluster, which does not answer'), 'Waits for the platform cluster, which does not answer')
  assert.deepEqual([sentence('Runs in staging'), sentence('Runs in staging.')], ['Runs in staging.', 'Runs in staging.'])
  assert.deepEqual([large('v1.0.0 starts'), large('no fix yet')], ['v1.0.0 starts', 'No fix yet'])
})

test('Pave hands on what a check says, and the page still speaks in sentences', () => {
  assert.equal(waiting('the repository', '09:07 today'), 'Waits for the repository, since 09:07 today.')
  assert.equal(waiting('v1.1.0 gets 10 of 100 calls'), 'v1.1.0 gets 10 of 100 calls.')
  assert.equal(waiting('pave-approval, which says: Leila asked for it. Sofia can say yes.', '04:08 today'), 'Waits for the approval page, since 04:08 today. It says: Leila asked for it. Sofia can say yes.')
  assert.equal(whoSays(['Security and from Ravi']), 'Security and Ravi')
  for (const says of ['v1.0.0 starts', 'v1.0.0 starts, and nobody can call it yet', 'v1.0.1 starts beside v1.0.0']) assert.equal(wellIn({ healthy: false, says }), undefined, says)
  assert.deepEqual([wellIn({ healthy: false, says: 'v1.0.0 is blocked: no cluster starts it any more' }), wellIn({ healthy: false, says: 'v1.0.0 does not start: it finds no database' }), wellIn({ healthy: true })], [false, false, true])
  assert.equal(whoSays(['Sofia Marques', 'Yuki Tanaka']), 'Sofia Marques or Yuki Tanaka')
  assert.equal(whoSays(['Security', 'Sofia or Yuki']), 'Security and Sofia or Yuki', 'both of them, not one of the three')
  assert.equal(whoSays(['Security', 'Yuki']), 'Security and Yuki')
  assert.equal(lastDay('2027-09-17'), 'Last day: 17 September 2027.')
  assert.equal(lastDay('no fix yet, so no last day'), 'No fix yet, so no last day.')
})

test('Names', () => {
  assert.equal(plain('partner/card-processor'), 'card processor')
  assert.equal(title('checkout'), 'Checkout')
  assert.equal(person('leila-haddad'), 'Leila Haddad')
  assert.deepEqual([program('letterbox-production'), program('org-admin'), program('leila-haddad')], ['The letterbox of production', 'The program of company-org', undefined])
  assert.deepEqual([program('look-door'), program('pave-approval'), program('pave-releases')], ['The door for looks', 'The approval page', 'Pave'])
  assert.equal(list(['a', 'b', 'c']), 'a, b and c')
  assert.equal(list(['a', 'b'], 'or'), 'a or b')
})

test('What is under way says first what it is', () => {
  assert.equal(about('preview') + waiting('room for one more test copy', '05:40 today'), 'Test copy: Waits for room for one more test copy, since 05:40 today.')
  assert.equal(about('something-new') + about(undefined), '', 'an ask without a word here goes without')
})

test('The times below a chart stand at their place, whatever minute the points begin at', () => {
  const every = (from: string, many: number) => Array.from({ length: many }, (_, n) => ({ at: new Date(Date.parse(from) + n * 30 * 60_000).toISOString() }))
  assert.deepEqual(hours(every('2026-12-25T01:57:37Z', 8)), [{ n: 0, says: '01:57' }, { n: 7, says: '05:27' }], 'too young for two of them: when it begins and ends')
  const day = hours(every('2026-12-25T07:15:00Z', 48))
  assert.deepEqual(day.map(mark => mark.says), ['12:00', '18:00', '00:00', '06:00'])
  assert.equal(day[0].n, 9.5, 'noon is half way from 11:45 to 12:15')
  assert.deepEqual(hours(every('2027-06-01T07:00:00Z', 48)).map(mark => mark.says), ['12:00', '18:00', '00:00', '06:00'], 'in summer too, in London time')
  assert.deepEqual(hours([]), [])
})

test('A run record about one of our own repositories leads to no page of an app', () => {
  assert.deepEqual(['company-org', 'platform-cli', 'security-guardrails', 'team-checkout', '.github'].map(isOurs), [true, true, true, true, true])
  assert.deepEqual(['refunds', 'practice-letters', 'partner/card-processor'].map(isOurs), [false, false, false])
})
