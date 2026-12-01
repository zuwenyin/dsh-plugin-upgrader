/**
 * Data loading and the operations the tab performs.
 *
 * Every call goes to this bundle's own host routes: the browser cannot read the
 * profile's dependency list, and a private registry would be unreachable from a
 * page anyway.
 *
 * @module dsh-plugin-upgrader/client/api
 */
import { getReact } from './env.ts'
import { isRequestFailure, readJson, type RequestFailure } from './format.ts'
import type { HostInfo, JobSnapshot, Overview, StepRecord } from './types.ts'

/** Host route prefix registered by the host half. */
export const API = '/api/plugin-upgrader'

/** How often a running batch job is polled. */
export const POLL_MS = 800

/** The loaded overview plus its request state. */
export interface OverviewState {
  data: Overview | undefined
  error: string | undefined
  loading: boolean
  reload: (force?: boolean) => void
}

/** What a finished job's results say the tab should show. */
export interface Settled {
  failures: { name: string; message?: string; detail?: string }[]
  restartRequired: boolean
}

/**
 * Load the overview once and on demand.
 *
 * @param localeId - active locale id for localized metadata.
 * @returns the load state and a reload trigger.
 */
export function useOverview(localeId: string): OverviewState {
  const React = getReact()
  const [state, setState] = React.useState<{ data: Overview | undefined; error: string | undefined; loading: boolean }>(
    { data: undefined, error: undefined, loading: true },
  )
  const [tick, setTick] = React.useState(0)
  const [force, setForce] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    setState((current) => ({ ...current, loading: true, error: undefined }))
    const query = new URLSearchParams({ refresh: force ? '1' : '0', locale: localeId })
    fetch(`${API}/overview?${query.toString()}`, { credentials: 'same-origin' })
      .then((response) => readJson<Overview>(response))
      .then((data) => {
        if (cancelled) return
        setState({ data, error: undefined, loading: false })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setState((current) => ({
          data: current.data,
          error: error instanceof Error ? error.message : String(error),
          loading: false,
        }))
      })
    return () => {
      cancelled = true
    }
  }, [localeId, tick, force])

  const reload = React.useCallback((shouldForce = false) => {
    setForce(shouldForce)
    setTick((value) => value + 1)
  }, [])

  return { ...state, reload }
}

/**
 * Start a batch of steps.
 *
 * @param steps - the steps to run.
 * @returns the new job id.
 * @throws a {@link RequestFailure}; a 409 carries the id of the running job.
 */
export async function startJob(steps: StepRecord[]): Promise<string> {
  const response = await fetch(`${API}/job`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ steps }),
  })
  const started = await readJson<{ id: string }>(response)
  return started.id
}

/** Polling controls for one batch. */
export interface WatchOptions {
  /** False once the tab unmounted; polling stops. */
  isAlive: () => boolean
  /** Called with every snapshot. */
  onSnapshot: (snapshot: JobSnapshot) => void
  /** Where to wait between polls; tests pass a no-wait version. */
  delay?: ((ms: number) => Promise<void>) | undefined
}

/**
 * How many polls in a row may fail before the tab gives up on the batch.
 *
 * A batch that installs spends minutes inside pnpm and the host answers from the
 * same thread, so a single poll can time out or come back 5xx while the install
 * is perfectly healthy. Treating the first miss as "the host restarted" is what
 * once told users their upgrade was lost when it had in fact just finished. At
 * an 800 ms poll, four misses is ~3 seconds of silence.
 */
export const WATCH_MISS_LIMIT = 4

/**
 * Poll a job until it settles.
 *
 * @param id - the job id.
 * @param options - liveness probe and snapshot sink.
 * @returns the settled snapshot, or undefined when polling stopped early.
 */
export async function watchJob(id: string, options: WatchOptions): Promise<JobSnapshot | undefined> {
  const wait = options.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  let missed = 0
  for (;;) {
    if (!options.isAlive()) return undefined
    /**
     * `fetch` itself can reject — the host is briefly unreachable while it
     * restarts, and a keep-alive socket can be closed under a long install.
     * That rejection used to escape the loop entirely, which is how a healthy
     * batch became a "lost contact" banner.
     */
    const snapshot = await fetch(`${API}/job?id=${encodeURIComponent(id)}`, { credentials: 'same-origin' })
      .then((response) => readJson<JobSnapshot>(response))
      .catch(() => undefined)
    if (snapshot === undefined) {
      /**
       * One failed poll is not the end of the batch. The job map lives in the
       * host process, and the host is busy installing; asking again is cheap,
       * while declaring the batch lost is not.
       */
      missed += 1
      if (missed >= WATCH_MISS_LIMIT) return undefined
      // eslint-disable-next-line no-await-in-loop
      await wait(POLL_MS)
      continue
    }
    missed = 0
    if (options.isAlive()) options.onSnapshot(snapshot)
    if (snapshot.status !== 'running' && snapshot.status !== 'queued') return snapshot
    // eslint-disable-next-line no-await-in-loop
    await wait(POLL_MS)
  }
}

/**
 * Start a batch, adopting a job that is already running.
 *
 * A batch already in flight is not an error the user caused: the tab adopts it
 * and keeps reporting its progress rather than showing a dead "busy".
 *
 * @param steps - the steps to run.
 * @param watch - polls an adopted or fresh job to completion.
 * @returns either the started id, an adopted snapshot, or a failure.
 */
export async function submitJob(
  steps: StepRecord[],
  watch: (id: string) => Promise<JobSnapshot | undefined>,
): Promise<
  | { kind: 'started'; id: string; settled: JobSnapshot | undefined }
  | { kind: 'adopted'; settled: JobSnapshot | undefined }
  | { kind: 'failed'; error: unknown }
> {
  try {
    const id = await startJob(steps)
    return { kind: 'started', id, settled: await watch(id) }
  } catch (error) {
    if (isRequestFailure(error) && error.status === 409 && typeof error.body?.id === 'string') {
      return { kind: 'adopted', settled: await watch(error.body.id) }
    }
    return { kind: 'failed', error }
  }
}

/**
 * Ask the host to stop the in-flight step.
 *
 * @returns nothing; the poll loop reports the final state anyway.
 */
export async function cancelJob(): Promise<void> {
  try {
    await fetch(`${API}/cancel`, { method: 'POST', credentials: 'same-origin' })
  } catch {
    /* the poll loop reports the final state anyway */
  }
}

/**
 * Ask the host whether one registry is reachable right now.
 *
 * The browser cannot make this call itself: a registry answers a cross-origin
 * preflight with whatever it likes, and a private one behind a token answers
 * nothing at all from a page. The host does the request and reports the verdict
 * plus the underlying cause.
 *
 * @param registry - the address to test.
 * @returns whether it answered and what to show the user.
 * @throws a {@link RequestFailure} when the host rejects the address.
 */
export async function probeRegistry(registry: string): Promise<RegistryProbe> {
  const response = await fetch(`${API}/registry/test`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ registry }),
  })
  return readJson<RegistryProbe>(response)
}

/** What {@link probeRegistry} found. */
export interface RegistryProbe {
  /** Whether the source answered with a 2xx. */
  ok: boolean
  /** One sentence for the dialog. */
  detail: string
  /** Round-trip time in milliseconds, when the request completed. */
  ms?: number
}

/**
 * Read how this host was started, for the restart dialog.
 *
 * @returns the pid to watch and the instruction that finishes the restart.
 * @throws a {@link RequestFailure} when the host is unreachable, which is its
 *   own signal: the page only asks after telling the user to restart.
 */
export async function readHostInfo(): Promise<HostInfo> {
  const response = await fetch(`${API}/host`, { credentials: 'same-origin' })
  return readJson<HostInfo>(response)
}

/**
 * Ask the host to restart DSH.
 *
 * The host stops the desktop app from outside and starts it again, because a
 * page cannot: see `../host/relaunch.ts`. It answers before it acts, so a
 * resolved call means the restart is under way, not that it finished — the
 * dialog watches the pid for that.
 *
 * @returns when the host has started the restart.
 * @throws a {@link RequestFailure} the host refused it (`restart-unsupported`
 *   when it was started from a terminal, `busy` while an upgrade is running) or
 *   could not start the helper.
 */
export async function requestRestart(): Promise<void> {
  const response = await fetch(`${API}/restart`, {
    method: 'POST',
    credentials: 'same-origin',
  })
  await readJson<{ restarting?: boolean }>(response)
}

/**
 * Summarize a settled job for the banner.
 *
 * @param settled - the finished snapshot.
 * @returns the failures and whether a restart is pending.
 */
export function summarize(settled: JobSnapshot | undefined): Settled {
  const results = Array.isArray(settled?.results) ? settled.results : []
  return {
    failures: results
      .filter((result) => result.ok !== true)
      .map((result) => ({ name: result.name, message: result.message, detail: result.detail })),
    restartRequired: results.some((result) => result.application === 'restart-required'),
  }
}
