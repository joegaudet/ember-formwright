// Reads protocol/support.json (NFR-5 of the plan) for the CI job of each language.
//
//   node scripts/support-matrix.mjs lanes <language>    the matrix of the job, as JSON
//   node scripts/support-matrix.mjs servers <language>  the --server arguments of pnpm conformance
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Reads protocol/support.json. */
export function loadSupport() {
  return JSON.parse(readFileSync(new URL('../protocol/support.json', import.meta.url), 'utf8'))
}

function languageOf(support, language) {
  const entry = support.languages[language]
  if (!entry) throw new Error(`${language} is not in protocol/support.json`)
  return entry
}

/** The GitHub Actions matrix of a language: one row for each lane. */
export function lanes(support, language) {
  const entry = languageOf(support, language)
  return { include: Object.entries(entry.lanes).map(([lane, versions]) => ({ lane, ...versions })) }
}

/** The `--server` arguments that start each conformance app of a language. */
export function serverArgs(support, language) {
  return languageOf(support, language)
    .servers.map(name => `--server ${name}`)
    .join(' ')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, language] = process.argv.slice(2)
  const support = loadSupport()
  if (command === 'lanes') console.log(JSON.stringify(lanes(support, language)))
  else if (command === 'servers') console.log(serverArgs(support, language))
  else {
    console.error('Usage: node scripts/support-matrix.mjs lanes|servers <language>')
    process.exit(2)
  }
}
