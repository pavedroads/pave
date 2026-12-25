// How a command ends. Its number says whose turn it is: 0 done, 3 4 5 yours, 6 a rule's, 9 ours, 10 only time's.
import { noWords, pageOf, site } from '@pavedroads/specs/words'
import { laptop, pageAt } from './address.ts'

/** What Pave says when it says no. `message` is always there, the rest when it helps. */
export type Refusal = {
  message: string
  page?: string
  file?: string
  line?: number
  hint?: string
  rule?: string
  limit?: string
  fix?: string
  ask?: string
  owner?: string
  incident?: string
  done?: string | string[]
  notYet?: string | string[]
}

export const exits = {
  0: 'done',
  3: 'fix your input',
  4: 'sign in again',
  5: 'not your role',
  6: 'a rule or a limit says no',
  9: 'the platform failed, it is not you',
  10: 'accepted, not ready yet',
}
export type Exit = keyof typeof exits

/** The page of the handbook about one kind of no. */
export const no = (word: typeof noWords[number]) => ({ page: pageOf.no(word) })
const pages: Partial<Record<Exit, string>> = { 3: `${site}/look-up/commands/`, 4: pageOf.no('sign-in-again'), 5: pageOf.no('not-your-role'), 9: pageOf.no('our-turn'), 10: pageOf.no('not-ready-yet') }

/** Every no names a page. Without a better one it is the page for this number. */
export class End extends Error {
  exit: Exit
  refusal: Refusal
  constructor(exit: Exit, refusal: Refusal | string) {
    const said = typeof refusal === 'string' ? { message: refusal } : refusal
    super(said.message)
    this.exit = exit
    this.refusal = { ...said, page: pageAt(said.page ?? pages[exit] ?? `${site}/no/`) }
  }
}

/** Your turn: something you typed or wrote does not fit. `hint` says what to do now. */
export const yours = (message: string, hint?: string, more: Partial<Refusal> = {}) => new End(3, { message, ...(hint ? { hint } : {}), ...more })
/** Your turn too, about an app that runs on this laptop. */
export const onLaptop = (message: string, hint?: string) => yours(message, hint, { page: laptop })
/** Our turn: something of ours is silent or broken. */
export const ours = (message: string, hint?: string, more: Partial<Refusal> = {}) => new End(9, { message, ...(hint ? { hint } : {}), ...more })
