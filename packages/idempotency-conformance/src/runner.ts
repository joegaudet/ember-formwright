import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { connect } from 'node:net'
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
  /**
   * Stops the process group of the start command, and waits until each process of the group
   * exits and the port is closed. So the next app on the port never meets this one.
   */
  stop(): Promise<void>
}

/**
 * Tells if a process accepts TCP connections on a port.
 *
 * @param host - The host, for example `127.0.0.1`.
 * @param port - The port.
 * @returns `true` when a connection opens.
 */
export function portAnswers(host: string, port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = connect({ host, port })
    const done = (answers: boolean) => {
      socket.destroy()
      resolve(answers)
    }
    socket.setTimeout(1_000, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

/** `true` when no process of the group is alive. */
function groupGone(group: number): boolean {
  try {
    process.kill(-group, 0)
    return false
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH'
  }
}

function signalGroup(group: number, signal: NodeJS.Signals) {
  try {
    process.kill(-group, signal)
  } catch {
    // The group is gone.
  }
}

/** Waits until `done` is true, or until the time is over. It tells if `done` became true. */
async function until(done: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms
  for (;;) {
    if (await done()) return true
    if (Date.now() > deadline) return false
    await sleep(50)
  }
}

/**
 * Starts the app of an entry with a profile, and waits until it answers. The app runs in its
 * own process group. When another process answers on the port of the entry, the start fails.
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
  const { hostname, port } = new URL(entry.url)
  if (await portAnswers(hostname, Number(port))) {
    throw new Error(
      `${entry.name}: port ${port} is in use. Another process answers on ${entry.url}. Stop it, then run again.`,
    )
  }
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
  // The shell can exit before the app: an app that the shell does not exec, or a server that
  // closes its port some time after SIGTERM. So wait for the whole group, then for the port.
  const stop = async () => {
    const group = child.pid
    if (group === undefined) return
    signalGroup(group, 'SIGTERM')
    if (!(await until(() => groupGone(group), 5_000))) {
      signalGroup(group, 'SIGKILL')
      await until(() => groupGone(group), 5_000)
    }
    await exit
    if (!(await until(async () => !(await portAnswers(hostname, Number(port))), 5_000))) {
      throw new Error(`${entry.name}: port ${port} is still open after the app stopped.`)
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
