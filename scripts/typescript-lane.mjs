// Compares the Node.js and the frameworks of the TypeScript packages with a lane of
// protocol/support.json (NFR-5 of the plan). The last step of
// .github/workflows/idempotency-typescript.yml runs it through pnpm, so it sees the Node.js
// that pnpm gives to the tests and the conformance apps:
//
//   pnpm exec node scripts/typescript-lane.mjs newest|previous
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadSupport } from './support-matrix.mjs'

/**
 * For each framework of the TypeScript lanes: the packages that install it, as a dev dependency,
 * in the package that tests it. The previous lane of the workflow installs the older major of
 * each one in the same package.
 */
export const FRAMEWORKS = {
  hono: [{ dir: 'packages/idempotency', name: 'hono' }],
  express: [{ dir: 'packages/idempotency-express', name: 'express' }],
  koa: [{ dir: 'packages/idempotency-koa', name: 'koa' }],
  fastify: [{ dir: 'packages/idempotency-fastify', name: 'fastify' }],
  nest: ['common', 'core', 'platform-express', 'platform-fastify'].map(part => ({
    dir: 'packages/idempotency-nest',
    name: `@nestjs/${part}`,
  })),
  // No package installs Next.js. @ember-formwright/idempotency-next wraps route handlers with the
  // Fetch API only, and its conformance app serves them on Node.js. So the lane value is the
  // version of the route handler API that the package follows, and there is nothing to compare.
  next: [],
}

/**
 * `true` when a version is in a lane value: `26.14.0` is in `26`, and `8.1.2` is in `8.1`.
 *
 * @param {string} version - The installed version.
 * @param {string} wanted - The value of the lane.
 */
export function inLane(version, wanted) {
  return version === wanted || version.startsWith(`${wanted}.`)
}

/**
 * The installed versions: Node.js, then each package of {@link FRAMEWORKS}.
 *
 * @param {URL} root - The root of the repo.
 * @returns {Array<{ key: string, name: string, version: string }>}
 */
export function installed(root) {
  const found = [{ key: 'node', name: 'node', version: process.versions.node }]
  for (const [key, packages] of Object.entries(FRAMEWORKS)) {
    for (const { dir, name } of packages) {
      const manifest = new URL(`${dir}/node_modules/${name}/package.json`, root)
      found.push({ key, name, version: JSON.parse(readFileSync(manifest, 'utf8')).version })
    }
  }
  return found
}

/**
 * The versions that are not in the lane, as lines for the log.
 *
 * @param {string} lane - The name of the lane.
 * @param {Record<string, string>} wanted - The versions of the lane.
 * @param {Array<{ key: string, name: string, version: string }>} found - From {@link installed}.
 * @returns {string[]}
 */
export function mismatches(lane, wanted, found) {
  return found
    .filter(({ key, version }) => !inLane(version, wanted[key]))
    .map(
      ({ key, name, version }) =>
        `${lane}: ${name} is ${version}, but protocol/support.json gives ${key} ${wanted[key]}`,
    )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lane = process.argv[2]
  const wanted = loadSupport().languages.typescript.lanes[lane]
  if (!wanted) {
    console.error('Usage: pnpm exec node scripts/typescript-lane.mjs newest|previous')
    process.exit(2)
  }
  const found = installed(new URL('../', import.meta.url))
  console.log(`${lane}: ${found.map(({ name, version }) => `${name} ${version}`).join(', ')}`)
  console.log(`${lane}: next ${wanted.next} is the route handler API only. No package installs it.`)
  const wrong = mismatches(lane, wanted, found)
  for (const line of wrong) console.error(line)
  if (wrong.length > 0) {
    console.error('Install the versions of the lane, or correct protocol/support.json.')
    process.exit(1)
  }
}
