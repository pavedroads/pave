// How a command ends. Its number says whose turn it is: 0 done, 3 4 5 yours, 6 a rule's, 9 ours, 10 only time's.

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

export class End extends Error {
  exit: Exit
  refusal: Refusal
  constructor(exit: Exit, refusal: Refusal | string) {
    const said = typeof refusal === 'string' ? { message: refusal } : refusal
    super(said.message)
    this.exit = exit
    this.refusal = said
  }
}

/** Your turn: something you typed or wrote does not fit. `hint` says what to do now. */
export const yours = (message: string, hint?: string, more: Partial<Refusal> = {}) => new End(3, { message, ...(hint ? { hint } : {}), ...more })
/** Our turn: something of ours is silent or broken. */
export const ours = (message: string, hint?: string, more: Partial<Refusal> = {}) => new End(9, { message, ...(hint ? { hint } : {}), ...more })
