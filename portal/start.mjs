// The first file of the image. OpenRiti's chart hands over its whole command: node packages/backend --config app-config.yaml ...
// Our images begin with Node itself and in another folder, so this file goes to /app and starts the server with the rest of these words.
import { createRequire } from 'node:module'

const words = process.argv.slice(2)
if (words[0] === 'node') words.splice(0, 2)
process.chdir(import.meta.dirname)
process.env.NODE_ENV ??= 'production'
process.argv = [process.argv[0], `${import.meta.dirname}/packages/backend`, ...words]
createRequire(import.meta.url)(process.argv[1])
