import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Profile } from './app.ts'
import { caseContext, conformanceCases } from './cases.ts'

/** The result of one case. */
export interface CaseResult {
  /** The name of the case. */
  readonly name: string
  /** The profile of the case. */
  readonly profile: Profile
  /** The error message of a failed case. */
  readonly error?: string
}

/**
 * Runs each case of one profile against a running app.
 *
 * @param url - The base URL of the app.
 * @param profile - The profile that the app runs.
 * @returns One result for each case.
 */
export async function runCases(url: string, profile: Profile): Promise<CaseResult[]> {
  const results: CaseResult[] = []
  for (const c of conformanceCases().filter(c => c.profile === profile)) {
    const context = caseContext(url)
    try {
      await c.run(context)
      results.push({ name: c.name, profile })
    } catch (error) {
      results.push({
        name: c.name,
        profile,
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      await context.settle()
    }
  }
  return results
}

/** One file of `servers.d`: how to start a conformance app. */
export interface ServerEntry {
  /** The name in the output and for `--server`. */
  readonly name: string
  /** The base URL of the app, for example `http://127.0.0.1:4301`. */
  readonly url: string
  /** The shell command that starts the app. */
  readonly start: string
  /** The folder of the command, relative to the repository root. The default is the root. */
  readonly cwd?: string
  /** More environment variables for the command. */
  readonly env?: Readonly<Record<string, string>>
  /** Variables that must be set. Without one, the runner skips the app. */
  readonly requires?: readonly string[]
  /** Seconds to wait for `GET /_conformance/health`. The default is 60. */
  readonly timeout?: number
  /** The profiles to run. The default is each profile. */
  readonly profiles?: readonly Profile[]
}

/**
 * Reads each `*.json` file of a `servers.d` folder.
 *
 * @param folder - The folder.
 * @returns The entries, by file name.
 */
export function readServers(folder: string): ServerEntry[] {
  return readdirSync(folder)
    .filter(file => file.endsWith('.json'))
    .sort()
    .map(file => JSON.parse(readFileSync(join(folder, file), 'utf8')) as ServerEntry)
}

/** A started app. */
export interface Started {
  /** The process of the start command. */
  readonly child: ChildProcess
  /** The output of the process so far. */
  output(): string
  /** Stops the process and its children. */
  stop(): Promise<void>
}

/**
 * Starts the app of an entry with a profile, and waits until it answers.
 *
 * @param entry - The entry.
 * @param profile - The profile, in `FW_IDEM_PROFILE`.
 * @param root - The repository root.
 * @returns The started app.
 */
export async function startServer(
  entry: ServerEntry,
  profile: Profile,
  root: string,
): Promise<Started> {
  const child = spawn('sh', ['-c', entry.start], {
    cwd: join(root, entry.cwd ?? '.'),
    env: { ...process.env, ...entry.env, FW_IDEM_PROFILE: profile },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout?.on('data', chunk => (output += String(chunk)))
  child.stderr?.on('data', chunk => (output += String(chunk)))
  let exited = false
  const exit = new Promise<void>(resolve =>
    child.on('exit', () => {
      exited = true
      resolve()
    }),
  )
  const stop = async () => {
    if (exited || child.pid === undefined) return
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      return
    }
    const killed = await Promise.race([exit.then(() => true), sleep(5_000).then(() => false)])
    if (!killed) {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        // The process is gone.
      }
    }
  }
  const deadline = Date.now() + (entry.timeout ?? 60) * 1_000
  for (;;) {
    if (exited) throw new Error(`${entry.name} stopped before it answered:\n${output}`)
    if (Date.now() > deadline) {
      await stop()
      throw new Error(`${entry.name} did not answer in ${entry.timeout ?? 60} s:\n${output}`)
    }
    try {
      const response = await fetch(`${entry.url}/_conformance/health`)
      if (response.ok) break
    } catch {
      // Not ready yet.
    }
    await sleep(200)
  }
  return { child, output: () => output, stop }
}

/**
 * Waits.
 *
 * @param ms - The time in milliseconds.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}
