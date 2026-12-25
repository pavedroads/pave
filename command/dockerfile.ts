// The Dockerfile of an app has three kinds of lines, and stands on one of our bases (rule SEC-10).
// This helps early. The lock in the shared build decides, on the finished image.

const from = /^FROM ghcr\.io\/pavedroads\/images\/([a-z0-9.-]+):[\d.-]+@sha256:[0-9a-f]{64}$/
const copy = /^COPY build\/\S+ \/app\/\S*$/
const start = /^ENTRYPOINT \["[^"]+"(, "[^"]+")*\]$/

export type Wrong = { line: number, message: string, hint?: string }

/** `bases`: the names of our bases, such as node-26. Empty when nobody could look. */
export function checkDockerfile(text: string, bases: string[]): Wrong[] {
  const wrong: Wrong[] = []
  // Git for Windows ends each line with two letters.
  const lines = text.replace(/[\r\n]+$/, '').split(/\r?\n/)
  const say = (line: number, message: string, hint?: string) => wrong.push({ line: line + 1, message, ...(hint ? { hint } : {}) })
  const base = from.exec(lines[0])?.[1]
  if (!base) {
    const image = /^FROM\s+(\S+)/i.exec(lines[0])?.[1]
    say(0, image ? `${image} is not one of our bases.` : 'It begins with FROM and one of our bases.', `Use ${nearest(image ?? '', bases)}. The exact line stands at https://github.com/pavedroads/platform-images`)
  } else if (bases.length && !bases.includes(base)) say(0, `${base} is not one of our bases.`, `Use ${nearest(base, bases)}.`)
  lines.slice(1).forEach((line, k) => {
    const at = k + 1, last = at === lines.length - 1
    if (last ? !start.test(line) : !copy.test(line)) {
      if (last) say(at, 'The last line says how the app starts.', 'Write ENTRYPOINT ["program", "file"]')
      else if (/^\s*(#.*)?$/.test(line)) say(at, 'Empty lines and remarks have no place here.', 'Take the line out.')
      else say(at, `${line.split(/\s/)[0]} has no place here.`, 'Between FROM and ENTRYPOINT stand only lines like COPY build/app /app/')
    }
  })
  return wrong
}

function nearest(image: string, bases: string[]): string {
  const names = bases.length ? bases : ['node-26', 'java-25']
  const word = /java|jdk|jre|temurin|corretto|maven/i.test(image) ? 'java' : /node|bun|deno/i.test(image) ? 'node' : ''
  return names.find(name => word && name.startsWith(word)) ?? names.join(' or ')
}
