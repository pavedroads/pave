// A no, or a "not now", for the person who asked. One or two sentences, a page that says more, and what helps.
export type More = {
  file?: string; line?: number; hint?: string                                      // your input
  rule?: string; limit?: string; fix?: string; ask?: string; owner?: string        // a rule or a limit
  incident?: string; done?: string; notYet?: string; record?: string               // our trouble. With a record it goes on by itself
  again?: boolean                                                                  // sign in again, now
}
export class No extends Error {
  readonly status: number
  readonly page: string            // a path of the handbook, or the whole address of a record
  readonly more: More
  constructor(status: number, message: string, page: string, more: More = {}) { super(message); this.status = status; this.page = page; this.more = more }
}
export const wrong = (message: string, page = '/no/not-a-word/', more: More = {}) => new No(400, message, page, more)
export const notThere = (message: string) => new No(404, message, '/no/not-found/')
export const notYou = (message: string, more: More = {}) => new No(403, message, '/no/not-your-role/', more)
export const limit = (message: string, page: string, more: More = {}) => new No(422, message, page, more)
export const ours = (message: string, more: More = {}) => new No(503, message, '/no/our-turn/', more)
