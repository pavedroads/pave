// Where everything is. One setting moves it all: PAVE_ADDRESS, such as pavedroads.localhost:7080.
const at = process.env.PAVE_ADDRESS || 'pavedroads.localhost:7080'
const scheme = /(^|\.)localhost(:\d+)?$/.test(at) ? 'http' : 'https'

/** http://api.pavedroads.localhost:7080 */
export const addressOf = (name: string) => `${scheme}://${name}.${at}`
/** http://refunds.staging.pavedroads.localhost:7080 */
export const appAddress = (app: string, environment: string) => addressOf(`${app}.${environment}`)
/** Who signs people in. */
export const issuer = `${addressOf('login')}/realms/pavedroads`
/** Is all of this on our own computer, behind a way that somebody has to open first? */
export const isHere = scheme === 'http'
/** Where our repositories are. PAVE_GITHUB names another place, for the tests. */
export const github = process.env.PAVE_GITHUB || 'https://github.com/pavedroads'
export const site = 'https://pavedroads.dev'
