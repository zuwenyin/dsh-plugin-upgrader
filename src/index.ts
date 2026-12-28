/**
 * Host half of the dsh-plugin-upgrader bundle.
 *
 * The Plugins page's own tabs run in the browser, and the browser cannot read
 * the profile's dependency list or reach the npm registry reliably (CORS,
 * private registries, tokens). This half owns the five things the page needs:
 *
 *   GET  /api/plugin-upgrader/overview      installed bundles + published versions
 *   POST /api/plugin-upgrader/job           start a batch of upgrade/switch steps
 *   GET  /api/plugin-upgrader/job?id=<id>   poll that batch
 *   POST /api/plugin-upgrader/cancel        stop the in-flight step
 *   POST /api/plugin-upgrader/registry/test is one registry reachable right now?
 *   GET  /api/plugin-upgrader/host          this process's pid and how to restart it
 *   POST /api/plugin-upgrader/restart       restart DSH (desktop, Windows only)
 *
 * Every route is loopback-only: a batch installs packages, so a paired remote
 * device or a cross-site page must never reach it. The restart route is
 * loopback-only for the same reason the others are — it stops the application.
 *
 * Upgrade semantics follow the profile manager itself: a different version of
 * an already-installed package is a removal plus an installation, because
 * `installBundle` refuses a spec that names an installed dependency
 * (`already-installed`). The old version is reported back so the caller can
 * offer a restore.
 *
 * The user settings are `registry` and `customRegistries` (see
 * `./host/config.ts`): the first decides both which registry the version list is
 * read from and which one an install asks first, the second is the list of
 * sources the picker offers beside the two built-in ones. Both are declared
 * volatile so the host's settings service exposes them, and so a change reaches
 * the running plugin without restarting DSH. `pnpmTuning` is the third: it lets
 * a batch shorten pnpm's retry waits in the profile (`./host/pnpm-tuning.ts`).
 *
 * @module dsh-plugin-upgrader
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { savedPnpmTuning, savedRegistry, type UpgraderConfig } from './host/config.ts'
import { writeJson, isLoopbackRequest, readJsonBody } from './host/http.ts'
import { buildHostInfo, type HostInfo } from './host/hostinfo.ts'
import { describeLinkRepair, repairProfileLinks } from './host/links.ts'
import { buildOverview } from './host/overview.ts'
import { RESTART_DELAY_MS, startRelauncher } from './host/relaunch.ts'
import { removeStep, runStep, toggleStep, validateStep, type InstallGuard, type StepOutcome } from './host/install.ts'
import { profileDirFrom, recoverPendingDrops, setProfileDir } from './host/manifest.ts'
import { applyTuning, type TuningResult } from './host/pnpm-tuning.ts'
import { nextPhase, type Phase } from './host/progress.ts'
import {
  dshRequirementOf,
  fetchPackument,
  probeRegistry,
  type PackumentEntry,
  type TagEntry,
  type VersionManifest,
} from './host/registry.ts'
import { runtimeVersionOf } from './host/runtime.ts'
import {
  asPluginManager,
  type HostContext,
  type InstallLogChunk,
  type InstallState,
  type PluginManager,
} from './host/manager.ts'

/**
 * The plugin's config schema, read by the loader before `apply` runs.
 *
 * Exported as a value rather than declared inside `apply` because the loader
 * looks for `Config` on the module namespace itself; a schema the running
 * plugin never exposes is a schema the settings page cannot find.
 */
export { Config } from './host/config.ts'

/** Stable plugin name; matches the cordis.patch.yml insert id. */
export const name = 'plugin-upgrader'

/** The web server is the only hard dependency; pluginManager is read lazily. */
export const inject = ['webServer']

/**
 * Prefix every route this bundle owns. The prefix is registered without a
 * trailing slash because the carrier matches `path` exactly or `path + '/'`;
 * a trailing slash here would only ever match the bare prefix itself.
 */
const API_PREFIX = '/api/plugin-upgrader'

/** Path segments are sliced off after the registered prefix. */
const API_BASE = `${API_PREFIX}/`

/** Finished jobs are kept only long enough for the last poll to read them. */
const JOB_RETENTION_MS = 10 * 60 * 1000

/**
 * A job that stops reporting progress for this long is treated as abandoned
 * and no longer blocks new work.
 *
 * The heartbeat is a timer, not a per-step write: a single installation can
 * legitimately run for minutes while pnpm verifies a lockfile, and that work is
 * not visible as a finished step.
 */
const STALE_JOB_MS = 15 * 60 * 1000

/** How often a running job re-stamps its heartbeat, independently of steps. */
const HEARTBEAT_MS = 2 * 1000

/** How many log lines one job keeps for the panel. */
const JOB_LOG_LIMIT = 400

/** How many characters of pnpm output one job keeps across all its steps. */
const JOB_LOG_CHARS = 24 * 1024

/** How many log lines the overview ships for a job the tab adopts. */
const ADOPTED_LOG_LIMIT = 60

/**
 * How much of the newest pnpm line the panel shows.
 *
 * A single warning line can carry a whole URL plus retry bookkeeping; the tab
 * renders this inline next to the phase, so it is clipped from the left — the
 * tail of a pnpm warning says what failed, the head only repeats the registry.
 */
const ACTIVITY_CHARS = 120

/** Lifecycle of one batch. */
type JobStatus = 'queued' | 'running' | 'finished' | 'cancelled'

/**
 * Where the batch bookkeeping lives.
 *
 * These maps used to be locals of `apply`, which made every batch disappear the
 * moment the host replaced this plugin's code. The host does exactly that while
 * a batch is running: a batch is what upgrades other plugins, and HMR evicts
 * any loaded file whose bytes changed — including this one, when the user
 * upgrades the upgrader, or when a linked checkout is rebuilt. The tab then
 * polls a job id the new instance has never heard of, gets `unknown-job`, and
 * reports "lost contact" over an install that finished perfectly well.
 *
 * A module-level `const` would not fix that: HMR re-evaluates the module, so a
 * fresh module scope is created and the map would start empty again. Only an
 * object reached through `globalThis` outlives the re-evaluation. That is the
 * point of the symbol — the same key is found by the replacement module, so the
 * new instance adopts the batch that is still running in the old one instead of
 * pretending it never existed.
 *
 * The map is still expected to empty out on a real restart, which is correct:
 * a restarted host has no running batch to report.
 */
const JOB_STORE_KEY = Symbol.for('dsh-plugin-upgrader/jobs')

/**
 * The key the registry caches live under, alongside {@link JOB_STORE_KEY}.
 *
 * Same symbol, same reason: a reloaded module must find the answers the previous
 * instance already paid for instead of reading every packument again.
 */
const CACHE_STORE_KEY = Symbol.for('dsh-plugin-upgrader/registry-cache')

/** One batch of steps, as the browser polls it. */
interface JobRecord {
  id: string
  status: JobStatus
  total: number
  done: number
  failed: number
  results: StepOutcome[]
  log: string[]
  /** Characters kept in `log`, so a chatty pnpm run cannot grow without limit. */
  logChars: number
  cancelled: boolean
  startedAt: number
  finishedAt?: number
  heartbeatAt?: number
  /** The step being worked on, when one is in flight. */
  current?: string
  /** When that step started, so the panel can show a live elapsed time. */
  stepStartedAt?: number
  /** What that step is doing right now. */
  phase?: Phase
  /**
   * Which verb that step runs.
   *
   * `phase` only says where pnpm is (`installing`, `verifying`, `applying`),
   * and pnpm walks a removal through the same phases it walks an install
   * through — it even re-checks the lockfile first. Reporting a removal from
   * the phase alone therefore names the wrong action, so the panel is told the
   * verb separately instead of guessing it from the progress.
   */
  action?: 'upgrade' | 'switch' | 'remove' | 'enable' | 'disable'
  /**
   * The last thing pnpm printed, trimmed.
   *
   * A phase alone cannot distinguish "downloading" from "stuck on the eleventh
   * registry timeout", and those look identical to somebody watching a clock
   * climb. This is the newest non-blank line, so the panel can show the actual
   * work instead of only its category.
   */
  activity?: string
  /** 1-based number of the registry being tried, and how many there are. */
  attempt?: { index: number; total: number; registry: string | null }
  cacheDirty?: boolean
  abandoned?: boolean
  /**
   * The request ids this job has run under, newest last.
   */
  requestIds: string[]
}

/**
 * The state that has to outlive a module replacement.
 *
 * `jobs` is keyed by job id and read by the poll route; `live` is the batch the
 * manager events belong to. Both are reached through `globalThis` so a
 * replacement module instance adopts a batch that is still running rather than
 * answering `unknown-job` for it.
 */
interface JobStore {
  jobs: Map<string, JobRecord>
  /** The job manager events belong to, while one is running. */
  live: JobRecord | null
  /** The installation the manager is currently running, for cancellation. */
  inFlight: { requestId: string } | null
}

/**
 * The shared batch store, created once per process.
 *
 * Read through `globalThis` rather than a module-level constant: a replaced
 * module gets a fresh scope, so a module-level map would be empty again and the
 * very batch that caused the replacement would vanish.
 *
 * Exported so a test can prove a re-evaluated module adopts the same map
 * instead of starting empty — which is the whole point of keeping it off the
 * module scope.
 *
 * @returns the process-wide store.
 */
export function sharedJobStore(): JobStore {
  const scope = globalThis as { [JOB_STORE_KEY]?: JobStore }
  let store = scope[JOB_STORE_KEY]
  if (store === undefined) {
    store = { jobs: new Map(), live: null, inFlight: null }
    scope[JOB_STORE_KEY] = store
  }
  return store
}

/**
 * The registry answers one page load already paid for, kept across reloads.
 *
 * Same reasoning as the batch store above, for the same reason: a reload of this
 * plugin — which is what upgrading the upgrader does — re-evaluates the module
 * and would otherwise start with empty caches. The next page open then re-reads
 * every packument from the network, which on a slow package is the difference
 * between a second and half a minute.
 *
 * The entries carry their own timestamps and expire on `PACKUMENT_TTL_MS`, so a
 * surviving cache can never serve a stale answer past its TTL; `force` still
 * bypasses it. Nothing is written to disk, so a real restart starts cold, as it
 * should.
 *
 * @returns the process-wide cache pair.
 */
export function sharedRegistryCache(): { packuments: Map<string, PackumentEntry>; tags: Map<string, TagEntry> } {
  const scope = globalThis as {
    [CACHE_STORE_KEY]?: { packuments: Map<string, PackumentEntry>; tags: Map<string, TagEntry> }
  }
  let store = scope[CACHE_STORE_KEY]
  if (store === undefined) {
    store = { packuments: new Map(), tags: new Map() }
    scope[CACHE_STORE_KEY] = store
  }
  return store
}

/** One step as the request body carries it, before validation. */
interface RawStep {
  name: string
  /** Absent on a `remove` / `enable` / `disable` step: there is no version to install. */
  version?: string
  action?: 'upgrade' | 'switch' | 'remove' | 'enable' | 'disable'
  enabled?: boolean
  approveBuilds?: string[]
}

/**
 * Mount the host half.
 *
 * @param ctx - the plugin context.
 * @param config - the validated config; `registry` is a live reference, so it
 *   is read per request instead of copied once at load.
 */
export function apply(ctx: HostContext, config?: UpgraderConfig): void {
  /*
   * Record the profile the launcher reported, before anything can ask for it.
   *
   * `profileContext.dir` is the directory the plugin manager itself writes to,
   * so it names the same profile this plugin is editing. The service is absent
   * on a desktop host and on a composition booted without a launcher, and then
   * `profileDirFrom` falls back to recognising a profile in the cwd; recording
   * `undefined` keeps that path intact instead of pinning a wrong answer.
   */
  const launcher = ctx.get('profileContext', false) as { dir?: unknown } | null | undefined
  setProfileDir(typeof launcher?.dir === 'string' ? launcher.dir : undefined)

  const { packuments: packumentCache, tags: tagCache } = sharedRegistryCache()
  const store = sharedJobStore()
  const jobs = store.jobs

  /**
   * The registry the user picked, read fresh on every use.
   *
   * The reference is updated in place when the settings form writes, so
   * capturing the value once at load would pin the plugin to the registry it
   * started with — the exact bug a reload-free setting exists to avoid.
   */
  const chosenRegistry = (): string => savedRegistry(config)

  const pruneJobs = (): void => {
    const cutoff = Date.now() - JOB_RETENTION_MS
    for (const [id, job] of jobs) {
      if (job.finishedAt !== undefined && job.finishedAt < cutoff) jobs.delete(id)
    }
  }

  /**
   * Append one line, dropping the oldest once the job holds too much text.
   *
   * @param job - the job to append to.
   * @param message - the text of the line.
   */
  const appendLog = (job: JobRecord, message: string): void => {
    const text = message.trimEnd()
    if (text === '') return
    for (const line of text.split(/\r?\n/)) {
      if (line.trim() === '') continue
      job.log.push(line)
      job.logChars += line.length
    }
    while (job.logChars > JOB_LOG_CHARS && job.log.length > 1) {
      job.logChars -= job.log.shift()?.length ?? 0
    }
    while (job.log.length > JOB_LOG_LIMIT) {
      job.logChars -= job.log.shift()?.length ?? 0
    }
  }

  /**
   * Say what the tuning pass did, in the run log.
   *
   * Every outcome is stated, including the ones that changed nothing: a batch
   * that starts with "pnpm retry settings: already set" is telling the reader
   * that the two minutes below are not this plugin's fault, and a batch that
   * could not write says so instead of silently running slow.
   *
   * @param result - what {@link applyTuning} reported.
   * @returns the log line.
   */
  const describeTuning = (result: TuningResult): string => {
    if (result.status === 'written') {
      const backup = result.backup === true ? ', original kept as pnpm-workspace.yaml.upgrader-bak' : ''
      return `pnpm retry settings: added ${result.added.join(', ')} to pnpm-workspace.yaml${backup}`
    }
    if (result.status === 'unchanged') return 'pnpm retry settings: already set'
    const detail = result.detail === undefined ? '' : ` (${result.detail})`
    return `pnpm retry settings: left alone — ${result.reason ?? 'skipped'}${detail}`
  }

  /** The manager, or a reason the request cannot be served. */
  const requireManager = (): PluginManager | undefined => asPluginManager(ctx.get('pluginManager', false))

  /**
   * The compatibility check handed to every step.
   *
   * It answers from the same packument the page already reads, so asking costs
   * at most one registry request — and only for a package the page has never
   * listed. When the requirement or the runtime version cannot be read, the
   * answer is "unknown" and the manager's own gate stays the final word; that
   * is deliberate, since guessing here would refuse versions that work.
   *
   * @returns the guard, or `undefined` when no runtime version could be read.
   */
  const buildGuard = (): InstallGuard | undefined => {
    const runtimeVersion = runtimeVersionOf(process.argv)
    if (runtimeVersion === undefined) return undefined
    return {
      runtimeVersion,
      requirementOf: async (name, version) => {
        const { data } = await fetchPackument(chosenRegistry(), name, packumentCache, false)
        if (data === undefined || data === null || typeof data !== 'object') return undefined
        const manifest = (data as { versions?: Record<string, VersionManifest | undefined> }).versions?.[version]
        const requirement = dshRequirementOf(manifest)
        return requirement === undefined ? undefined : { range: requirement.range }
      },
    }
  }

  /**
   * Run a batch job to completion in the background.
   *
   * The heartbeat is a timer, not a per-step write. One upgrade can spend
   * minutes inside a single pnpm run — verifying a lockfile, retrying a
   * registry — and none of that finishes a step, so a step-driven heartbeat
   * would declare a healthy job abandoned and let a second batch start.
   *
   * @param job - the mutable job record.
   * @param steps - the requested steps.
   */
  const runJob = async (job: JobRecord, steps: RawStep[]): Promise<void> => {
    const manager = requireManager()
    if (manager === undefined) {
      job.status = 'finished'
      job.finishedAt = Date.now()
      appendLog(job, 'job failed: plugin manager unavailable')
      return
    }
    /*
     * Put the profile's linked dependencies right before pnpm gets to run.
     *
     * `pnpm add` re-resolves every dependency it is not changing from
     * `pnpm-lock.yaml`, and on a profile reached through a junction a relative
     * `link:` entry can point at a directory that no longer exists. That is
     * what re-pointed this plugin's own linked checkout during a batch and made
     * the host drop the bundle, taking the Versions tab with it. Repairing the
     * spec, the lock entry and the `node_modules` link first keeps the next
     * pnpm run from detaching what it was not asked to touch; an unrepaired
     * mismatch stops the batch before any plugin is changed.
     */
    /*
     * Only pnpm batches need link repair and pnpm retry tuning. A toggle-only
     * batch never spawns pnpm, and `setBundleEnabled` must not be blocked by an
     * unrelated broken `link:` entry in the profile.
     */
    const pnpmBatch = steps.some(
      (step) => step.action !== 'remove' && step.action !== 'enable' && step.action !== 'disable',
    )
    if (pnpmBatch) {
      const links = repairProfileLinks(profileDirFrom())
      appendLog(job, describeLinkRepair(links))
      if (links.status === 'failed') {
        job.total = 1
        job.done = 1
        job.failed = 1
        job.results.push({
          name: 'profile links',
          version: '',
          spec: '',
          requestId: '',
          ok: false,
          stage: 'install',
          message: links.reason ?? 'link-repair-failed',
          detail: links.detail,
        })
        job.status = 'finished'
        job.finishedAt = Date.now()
        job.cacheDirty = true
        appendLog(job, 'batch stopped before any plugin was changed')
        return
      }
    }
    job.status = 'running'
    job.heartbeatAt = Date.now()
    store.live = job
    const beat = setInterval(() => {
      job.heartbeatAt = Date.now()
    }, HEARTBEAT_MS)
    try {
      /*
       * Shorten pnpm's retry waits before the first install, not per step.
       *
       * The setting lives in a file every pnpm run in this profile reads, so one
       * write covers the whole batch. It is best-effort by design: a lock held by
       * another writer, a read-only profile, or a user who turned the switch off
       * all leave the file alone and the batch runs exactly as it did before.
       */
      if (pnpmBatch && savedPnpmTuning(config)) {
        const tuning = applyTuning(profileDirFrom())
        appendLog(job, describeTuning(tuning))
      }
      for (const step of steps) {
        if (job.cancelled) break
        const removal = step.action === 'remove'
        const toggling = step.action === 'enable' || step.action === 'disable'
        job.current = removal || toggling ? step.name : `${step.name}@${step.version}`
        job.action = removal
          ? 'remove'
          : toggling
            ? step.action
            : step.action === 'switch'
              ? 'switch'
              : 'upgrade'
        job.stepStartedAt = Date.now()
        job.phase = 'waiting'
        job.activity = undefined
        job.attempt = undefined
        appendLog(job, `→ ${job.current}`)
        /*
         * Neither a removal nor a switch is an install with a different verb.
         * `runStep` ends by making sure a version is on disk — that is what an
         * upgrade wants and exactly what a removal does not (it would reinstall
         * the package the user asked to be rid of), and what a disable wants
         * even less. `removeStep` and `toggleStep` share the log, the outcome
         * shape and the job record, and nothing else.
         *
         * The install step is rebuilt rather than spread, so its action can only
         * ever be one of the two install verbs; `runStep` has no branch for
         * `remove` or `enable`/`disable` and must not be handed one.
         */
        const outcome = removal
          ? await removeStep(manager, step, (message) => appendLog(job, message))
          : toggling
            ? await toggleStep(
                manager,
                step,
                step.action === 'enable',
                (message) => appendLog(job, message),
              )
            : await runStep(
                manager,
                {
                  name: step.name,
                  version: step.version ?? '',
                  ...(step.action === 'switch' ? { action: 'switch' as const } : {}),
                  ...(step.enabled === undefined ? {} : { enabled: step.enabled }),
                  ...(step.approveBuilds === undefined ? {} : { approveBuilds: step.approveBuilds }),
                },
                (message) => appendLog(job, message),
                (requestId) => {
                  job.requestIds.push(requestId)
                  store.inFlight = { requestId }
                },
                chosenRegistry(),
                buildGuard(),
              )
        store.inFlight = null
        job.heartbeatAt = Date.now()
        job.results.push(outcome)
        job.done = job.results.length
        if (!outcome.ok) job.failed += 1
        appendLog(
          job,
          outcome.ok
            ? `✓ ${job.current} ${outcome.application ?? 'applied'}`
            : `✗ ${job.current} ${outcome.message ?? 'failed'}`,
        )
      }
    } finally {
      clearInterval(beat)
      /*
       * Only clear what this run owns. A replacement instance shares the store,
       * so a blind `store.live = null` from a run that is finishing would blind
       * whichever batch the new instance had just adopted.
       */
      if (store.live === job) store.live = null
      if (store.inFlight?.requestId === job.requestIds.at(-1)) store.inFlight = null
    }
    job.status = job.cancelled ? 'cancelled' : 'finished'
    job.current = undefined
    job.stepStartedAt = undefined
    job.phase = undefined
    job.action = undefined
    job.activity = undefined
    job.attempt = undefined
    job.finishedAt = Date.now()
    job.cacheDirty = true
  }

  /**
   * A running job is only blocking while it is actually making progress.
   *
   * @returns the live job, if one is genuinely running.
   */
  const activeJob = (): JobRecord | undefined => {
    for (const job of jobs.values()) {
      if (job.status !== 'running' && job.status !== 'queued') continue
      const seen = job.heartbeatAt ?? job.startedAt ?? 0
      if (Date.now() - seen < STALE_JOB_MS) return job
      job.status = 'finished'
      job.abandoned = true
      job.current = undefined
      job.finishedAt = Date.now()
      appendLog(job, '! job abandoned: no progress for 15 minutes')
    }
    return undefined
  }

  /**
   * This process, described the way the page needs it.
   *
   * Built fresh on every call and never cached: a page that polls this after
   * asking for a restart is comparing the pid it saw before against the one
   * answering now, and a cached value would make a real restart look like a
   * hang. `appPid` is the parent process — under the desktop shell that is the
   * application, and it is also the thing a restart has to stop.
   *
   * @returns what `GET /host` answers with and `POST /restart` decides from.
   */
  const hostInfo = (): HostInfo =>
    buildHostInfo({
      pid: process.pid,
      startedAt: Date.now() - Math.round(process.uptime() * 1000),
      execPath: process.execPath,
      argv: process.argv,
      profileDir: profileDirFrom() ?? null,
      appPid: process.ppid,
      platform: process.platform,
    })

  /**
   * One dispatcher for every route under the prefix.
   *
   * @param req - the request.
   * @param res - the response.
   */
  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!isLoopbackRequest(req)) {
      writeJson(res, 403, { error: 'loopback-only' })
      return
    }
    const url = new URL(req.url ?? '/', 'http://localhost')
    const pathname =
      url.pathname.endsWith('/') && url.pathname.length > API_BASE.length
        ? url.pathname.slice(0, -1)
        : url.pathname
    const route = pathname.startsWith(API_BASE) ? pathname.slice(API_BASE.length) : ''
    try {
      if (req.method === 'GET' && route === 'overview') {
        const force = url.searchParams.get('refresh') === '1'
        const locale: 'zh' | 'en' = url.searchParams.get('locale') === 'zh' ? 'zh' : 'en'
        pruneJobs()
        const live = activeJob()
        writeJson(res, 200, {
          ...(await buildOverview(ctx, packumentCache, tagCache, {
            force,
            locale,
            registry: chosenRegistry(),
          })),
          /**
           * The tab is remounted whenever the Plugins page is reopened, and the
           * job map only lives in this process. Reporting the live job lets a
           * fresh tab adopt work that is still running instead of firing a
           * second batch into a 409.
           */
          active:
            live === undefined
              ? null
              : {
                  id: live.id,
                  status: live.status,
                  total: live.total,
                  done: live.done,
                  failed: live.failed,
                  current: live.current,
                  startedAt: live.startedAt,
                  stepStartedAt: live.stepStartedAt,
                  phase: live.phase,
                  action: live.action,
                  activity: live.activity,
                  attempt: live.attempt,
                  /**
                   * The heartbeat the host re-stamps on a timer. It is the one
                   * value that proves the host is still working on this batch
                   * while pnpm says nothing, so the panel can tell a quiet
                   * install from a stalled one.
                   */
                  heartbeatAt: live.heartbeatAt,
                  log: live.log.slice(-ADOPTED_LOG_LIMIT),
                },
          jobs: [...jobs.entries()]
            .filter(([, job]) => job.finishedAt !== undefined)
            .map(([id, job]) => ({
              id,
              status: job.status,
              failed: job.failed,
              done: job.done,
              total: job.total,
              finishedAt: job.finishedAt,
            })),
        })
        return
      }
      if (req.method === 'POST' && route === 'job') {
        const body = await readJsonBody(req)
        const rawSteps = body?.steps
        const steps: unknown[] = Array.isArray(rawSteps) ? (rawSteps as unknown[]) : []
        if (steps.length === 0) {
          writeJson(res, 400, { error: 'no-steps' })
          return
        }
        for (const step of steps) {
          const problem = validateStep(step)
          if (problem !== undefined) {
            writeJson(res, 400, { error: problem })
            return
          }
        }
        const running = activeJob()
        if (running !== undefined) {
          writeJson(res, 409, {
            error: 'busy',
            id: running.id,
            current: running.current,
            done: running.done,
            total: running.total,
          })
          return
        }
        const id =
          globalThis.crypto?.randomUUID?.() ??
          `job-${Date.now()}-${Math.random().toString(36).slice(2)}`
        const job: JobRecord = {
          id,
          status: 'queued',
          total: steps.length,
          done: 0,
          failed: 0,
          results: [],
          log: [],
          logChars: 0,
          cancelled: false,
          startedAt: Date.now(),
          requestIds: [],
        }
        jobs.set(id, job)
        void runJob(job, steps as RawStep[]).catch((error: unknown) => {
          job.status = 'finished'
          job.finishedAt = Date.now()
          appendLog(job, `job failed: ${error instanceof Error ? error.message : String(error)}`)
        })
        writeJson(res, 202, { id })
        return
      }
      if (req.method === 'GET' && route === 'job') {
        const id = url.searchParams.get('id')
        const job = id === null ? undefined : jobs.get(id)
        if (job === undefined) {
          writeJson(res, 404, { error: 'unknown-job' })
          return
        }
        writeJson(res, 200, {
          id: job.id,
          status: job.status,
          total: job.total,
          done: job.done,
          failed: job.failed,
          current: job.current,
          phase: job.phase,
          action: job.action,
          activity: job.activity,
          attempt: job.attempt,
          startedAt: job.startedAt,
          stepStartedAt: job.stepStartedAt,
          finishedAt: job.finishedAt,
          abandoned: job.abandoned,
          /**
           * The heartbeat the host re-stamps on a timer, so the panel can see
           * that the batch is still being worked on even when pnpm is quiet.
           */
          heartbeatAt: job.heartbeatAt,
          log: job.log,
          results: job.results,
        })
        return
      }
      if (req.method === 'POST' && route === 'cancel') {
        const running = [...jobs.values()].find((job) => job.status === 'running')
        if (running === undefined) {
          writeJson(res, 200, { status: 'not-running' })
          return
        }
        running.cancelled = true
        appendLog(running, '! cancel requested')
        const manager = requireManager()
        const target = store.inFlight?.requestId ?? running.requestIds.at(-1)
        if (manager !== undefined && target !== undefined && target !== '') {
          try {
            const outcome = await manager.cancelInstall(target)
            appendLog(
              running,
              outcome.status === 'not-running'
                ? '! the installation already settled; the batch stops after it'
                : outcome.status === 'too-late'
                  ? '! past the point of cancellation; finishing the current step'
                  : 'stopping the running installation…',
            )
          } catch {
            /* the step settles on its own; the flag above already stops the batch */
          }
        }
        writeJson(res, 200, { status: 'cancelling' })
        return
      }
      if (req.method === 'GET' && route === 'host') {
        writeJson(res, 200, hostInfo())
        return
      }
      if (req.method === 'POST' && route === 'registry/test') {
        const body = await readJsonBody(req)
        const address = typeof body?.registry === 'string' ? body.registry.trim() : ''
        if (!/^https?:\/\/\S+$/i.test(address)) {
          writeJson(res, 400, { error: 'invalid-registry' })
          return
        }
        /*
         * Always the address the caller named, never the saved one: the whole
         * point of the button is to test a source before choosing it, including
         * one the user just typed and has not saved yet.
         */
        writeJson(res, 200, await probeRegistry(address))
        return
      }
      if (req.method === 'POST' && route === 'restart') {
        /*
         * A batch in flight is the one reason not to restart right now: pnpm is
         * mid-write, and killing the app under it is how a profile ends up with
         * half an install. The journal would recover it on the next start, but
         * a restart that quietly breaks the thing the user was waiting for is
         * worse than one that says "wait a moment".
         */
        const running = activeJob()
        if (running !== undefined) {
          writeJson(res, 409, { error: 'busy', id: running.id })
          return
        }
        /*
         * Start the helper first, answer second — in that order, because the
         * answer only means something if there is something to wait for. A
         * failed spawn is the one case worth a status code: the page must not
         * then sit there waiting for a restart that never began.
         */
        const info = hostInfo()
        if (!info.canRestart || info.appPid === null || info.appPath === null) {
          writeJson(res, 409, { error: 'restart-unsupported', kind: info.kind })
          return
        }
        try {
          startRelauncher({
            appPid: info.appPid,
            appPath: info.appPath,
            delayMs: RESTART_DELAY_MS,
          })
        } catch (error) {
          writeJson(res, 500, {
            error: error instanceof Error ? error.message : String(error),
          })
          return
        }
        /*
         * The answer has to leave before the app goes away, so the helper waits
         * a couple of seconds before it stops anything. This process is *not*
         * exited here: the shell treats a host that exits on its own as a
         * failure and puts an error dialog on screen, and the helper is about
         * to stop the whole tree anyway — waiting for that keeps the restart
         * quiet instead of showing the user a crash they did not have.
         */
        writeJson(res, 202, { restarting: true })
        return
      }
      writeJson(res, 404, { error: 'not-found' })
    } catch (error) {
      const status =
        typeof (error as { status?: unknown })?.status === 'number'
          ? (error as { status: number }).status
          : 500
      writeJson(res, status, { error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Mirror the manager's running pnpm output and phases into the job log.
   *
   * Without this the panel has nothing to show between a step starting and
   * finishing: a lockfile verification or a registry retry can occupy minutes.
   * Chunks from a removal carry no request id (the manager only tags the runs
   * its caller identified), so a chunk with no id is attributed to whatever job
   * is live — there is only ever one.
   *
   * The listeners are optional: a host whose manager does not emit these
   * events must still load the tab, so a failed subscription is ignored and
   * the panel simply falls back to per-step progress.
   *
   * @param name - the event name.
   * @param listener - the callback.
   * @param label - the effect label.
   */
  const subscribe = (name: string, listener: (payload: never) => void, label: string): void => {
    try {
      ctx.effect(
        () => ctx.on(name as 'plugin-manager/install-log', listener as (chunk: InstallLogChunk) => void),
        label,
      )
    } catch {
      /* the panel degrades to step-level progress */
    }
  }

  subscribe(
    'plugin-manager/install-log',
    (chunk: InstallLogChunk) => {
      const job = store.live
      if (job === null) return
      const tagged = chunk.requestId !== undefined && chunk.requestId !== ''
      if (tagged && !job.requestIds.includes(chunk.requestId as string)) return
      if (chunk.exitCode !== undefined && chunk.exitCode !== 0 && chunk.exitCode !== null) {
        appendLog(job, `! pnpm exited with ${chunk.exitCode}`)
      }
      appendLog(job, chunk.text)
      /**
       * The manager's `install-state` event is optional. Without this, a host
       * that does not emit it leaves the panel on `waiting` for the whole
       * install, which is what makes a two-minute step read as a hang.
       */
      job.phase = nextPhase(job.phase, chunk)
      /*
       * Keep the newest line as the activity. Everything pnpm says is one more
       * fact about what it is doing, and the phase is too coarse to answer the
       * only question a waiting person has: is it working or is it stuck?
       */
      const text = typeof chunk.text === 'string' ? chunk.text.trim() : ''
      if (text !== '') {
        const line = text.split(/\r?\n/).filter((part) => part.trim() !== '').at(-1) ?? ''
        const trimmed = line.trim()
        if (trimmed !== '') job.activity = trimmed.length > ACTIVITY_CHARS ? `…${trimmed.slice(-ACTIVITY_CHARS)}` : trimmed
      }
    },
    'plugin-upgrader: install output',
  )

  subscribe(
    'plugin-manager/install-state',
    (state: InstallState) => {
      const job = store.live
      if (job === null) return
      if (!job.requestIds.includes(state.requestId)) return
      job.phase = state.phase
      job.attempt =
        state.attempt === undefined
          ? undefined
          : {
              index: state.attempt.index,
              total: state.attempt.total,
              registry: state.attempt.registry,
            }
      if (state.attempt !== undefined && state.attempt.total > 1) {
        appendLog(
          job,
          `registry ${state.attempt.index}/${state.attempt.total}: ${state.attempt.registry ?? 'default'}`,
        )
      } else if (state.phase === 'applying') {
        appendLog(job, 'applying the change…')
      }
    },
    'plugin-upgrader: install phase',
  )

  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler }),
    'plugin-upgrader: routes',
  )

  /**
   * Repair drops whose installs never finished.
   *
   * An upgrade replaces a version by removing the dependency entry and letting
   * pnpm write the new one back. If the process dies inside that window — a
   * restart, a crash, a killed pnpm — the entry is gone and the package is
   * still on disk, which makes the plugin invisible to the manager. The journal
   * written before the drop is what makes that state recoverable, so it is read
   * here, on every load, before anything else can look at the profile.
   *
   * Every record is repaired, not just the first: a batch can leave more than
   * one behind, and each names a plugin that is currently invisible.
   */
  const dir = profileDirFrom()
  if (dir !== undefined) {
    try {
      for (const recovery of recoverPendingDrops(dir)) {
        if (recovery.kind !== 'restored') continue
        console.warn(
          `[plugin-upgrader] an interrupted upgrade left ${recovery.name} out of the profile manifest; ` +
            `restored it at ${recovery.spec}. Upgrade it again to finish.`,
        )
      }
    } catch (error) {
      // Recovery is a repair, never a precondition: a profile that cannot be
      // repaired must still load the tab, which is the only way to fix it.
      console.warn(
        `[plugin-upgrader] could not repair an interrupted upgrade: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  /*
   * Heal a stale local link on load as well, before any pnpm run gets the
   * chance to follow it. A plugin can be linked into a profile that moved
   * behind a junction while its lockfile still records the old relative path;
   * repairing that here means the next install started from DSH's own Plugins
   * page cannot detach this bundle either. Best effort only: a profile that
   * cannot be repaired must still get its tab.
   */
  if (dir !== undefined) {
    try {
      // Do not hold up startup behind another writer: the batch preflight runs
      // again, with the normal budget, before pnpm is allowed to run.
      const links = repairProfileLinks(dir, { waitMs: 0 })
      if (links.status === 'repaired' || links.status === 'failed') {
        console.warn(`[plugin-upgrader] ${describeLinkRepair(links)}`)
      }
    } catch (error) {
      console.warn(
        `[plugin-upgrader] could not check the profile's links: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
}
