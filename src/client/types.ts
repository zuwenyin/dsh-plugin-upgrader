/**
 * Shapes shared by every client module.
 *
 * The client half is bundled into one file that the DSH module loader
 * evaluates, so nothing here may reference a Node built-in.
 *
 * @module dsh-plugin-upgrader/client/types
 */

/** One rendered version line, as the host shapes it. */
export interface VersionRow {
  version: string
  time?: string
  deprecated?: string
  engine?: string
  current: boolean
  latest: boolean
  /** A GitHub path such as `/releases/tag/v1.2.3`, relative to `repoUrl`. */
  url?: string
  /** A fully resolvable address, when the host sent one. */
  href?: string
  /**
   * `false` when this release declares a DSH requirement the running host does
   * not meet.
   *
   * Absent when the answer is unknown — a manifest that declares nothing, or a
   * host whose own version could not be read. Only a range that was read and
   * rejected the runtime sets `false`, so the tab never turns "unknown" into
   * "unsupported".
   */
  compatible?: boolean
  /** The declared DSH requirement behind {@link compatible}. */
  requires?: string
}

/** One installed plugin, as the host reports it. */
export interface OverviewRow {
  name: string
  version?: string
  official: boolean
  availability: string
  installed: boolean
  enabled: boolean
  removable: boolean
  managed: boolean
  source?: string
  kind: string
  title: string
  description?: string
  icon?: string
  readOnlyReason?: string
  error: { code: string; diagnostic?: string } | null
  latest?: string
  repoUrl?: string
  upgradable: boolean
  versions: VersionRow[]
  tags: Record<string, string>
  totalVersions: number
  versionError?: string
  /** Releases the upstream registry has that the configured mirror does not. */
  mirrorMissing?: string[]
  pendingBuilds?: string[]
  /**
   * The newest release refuses to run on this DSH version.
   *
   * The row's upgrade button targets `latest`, so an incompatible newest release
   * has to stop being an upgrade — otherwise the click installs nothing and, on
   * the older path, removes what was there. Present only when a requirement was
   * read and did not admit this runtime.
   */
  blocked?: { version: string; requires: string }
  /**
   * The release that is *already installed* declares a requirement this DSH
   * version does not meet.
   *
   * The worse half of the same story as {@link blocked}: the host has already
   * refused to activate it, so the plugin is on disk but not running. `blocked`
   * only ever describes `latest`, so without this a plugin that stopped working
   * after a DSH upgrade looked like an ordinary up-to-date row.
   */
  installedIncompatible?: { requires: string }
  /**
   * The newest release this runtime may install, above the installed one.
   *
   * Equal to {@link latest} in the ordinary case; lower when `latest` cannot run
   * here. The row's button targets this instead of a release the host would
   * refuse, so "there is a newer version, but not for you" still has a way
   * forward.
   */
  recommended?: string
}

/** The overview response body. */
export interface Overview {
  generatedAt: number
  registry: string
  /**
   * The registry saved in this plugin's own config, verbatim.
   *
   * Empty means "follow pnpm". `registry` above is already resolved, so it
   * cannot tell the picker whether a choice was made.
   */
  savedRegistry?: string
  registries: { registry: string | null; fallbackRegistries: readonly string[]; resolved: string | null }
  runtimeVersion: string | null
  bundles: OverviewRow[]
  active?: JobSnapshot | null
  jobs?: { id: string; status: string; failed: number; done: number; total: number; finishedAt?: number }[]
}

/** One step's outcome inside a finished job. */
export interface StepResult {
  name: string
  version: string
  ok: boolean
  message?: string
  detail?: string
  application?: string
  /** The version put back after the failed step destroyed what was there. */
  rolledBack?: string
  /** The version that is back on disk but that the host could not activate. */
  inactive?: string
  /** Why a repair did not fully work. */
  rollbackReason?: string
  /**
   * The build scripts this step could not get past.
   *
   * pnpm refuses to run a dependency's install scripts unless the profile
   * approves them, and the manager records the refusal instead of choosing for
   * the user. Without this the failure is a wall of pnpm output and the next
   * attempt fails identically; with it the panel can name the decision.
   */
  pendingBuilds?: string[]
}

/** A batch job, as polled and as adopted from the overview. */
export interface JobSnapshot {
  id: string
  status: 'queued' | 'running' | 'finished' | 'cancelled' | string
  total: number
  done: number
  failed: number
  current?: string
  /** What the current step is doing, when the host knows. */
  phase?: 'installing' | 'cancelling' | 'applying' | 'waiting' | 'verifying'
  /**
   * Which verb the current step runs.
   *
   * The phase cannot answer this: pnpm walks a removal through the same phases
   * as an install, so a panel that infers the verb from progress calls an
   * uninstall "downloading and installing".
   */
  action?: 'upgrade' | 'switch' | 'remove' | 'enable' | 'disable'
  /** The newest line pnpm printed, so the panel can show actual work. */
  activity?: string
  /** Which registry is being tried, out of how many. */
  attempt?: { index: number; total: number; registry: string | null }
  startedAt?: number
  /** When the current step started; drives the live elapsed clock. */
  stepStartedAt?: number
  finishedAt?: number
  abandoned?: boolean
  /**
   * When the host last reported that it is still working on this batch.
   *
   * The host re-stamps it on a timer, so it keeps moving while pnpm is quiet —
   * during a registry retry, for instance. That is what tells a healthy but
   * silent install apart from a stalled one.
   */
  heartbeatAt?: number
  log: string[]
  results?: StepResult[]
}

/** One step sent to the host. */
export interface StepRecord {
  name: string
  /** Empty on a `remove` / `enable` / `disable` step: there is no version to install. */
  version: string
  action?: 'upgrade' | 'switch' | 'remove' | 'enable' | 'disable'
  enabled?: boolean
  approveBuilds?: string[]
}

/** A message shown above the list. */
export interface Banner {
  tone: 'err' | 'warn' | 'info'
  text: string
}

/** Who owns this host's lifecycle, as far as the page can act on it. */
export type HostKind = 'desktop' | 'cli'

/** What the host answers about itself, for the restart dialog. */
export interface HostInfo {
  pid: number
  startedAt: number
  kind: HostKind
  profileName: string | null
  profileDir: string | null
  /** A command line that starts this host again; empty when there is none. */
  command: string
  /** Whether the host can restart DSH itself, or only explain how. */
  canRestart: boolean
  /** The desktop app's pid, when the host can restart it. */
  appPid: number | null
  /** The executable that brings that app back, when there is one. */
  appPath: string | null
}

/** Best-effort translator: a locale binding, or the built-in copy. */
export type T = (key: string, ...args: unknown[]) => string

/** Locale entry: a string, or a function taking positional arguments. */
export type CopyValue = string | ((...args: never[]) => string)

/** One language's copy. */
export type Copy = Record<string, CopyValue>

/** The locale service, as far as this bundle calls it. */
export interface LocaleLike {
  getLocale?: () => { active?: unknown } | undefined
  subscribe?: (listener: () => void) => (() => void) | undefined
  register?: (namespace: string, dictionaries: Record<string, Copy>) => unknown
  bind?: (namespace: string) => ((key: string, ...args: never[]) => unknown) | undefined
}

/** The client plugin context, as far as this bundle calls it. */
export interface ClientContext {
  get: <T>(name: string, strict?: boolean) => T | undefined
  effect: (body: () => (() => void) | void, label?: string) => unknown
  slots: {
    inject: (name: string, body: () => unknown) => unknown
    register: (options: SlotOptions, component: unknown) => unknown
  }
}

/**
 * One settings form, as far as this bundle calls it.
 *
 * Mirrors the `configForms` controller: a snapshot, a subscription, and a
 * revision-fenced write. Only `set` is used, but `mutate` is declared because a
 * host that has the service has all of it, and a narrower type would have to be
 * re-checked at every call.
 */
export interface ConfigFormLike {
  getSnapshot: () => ConfigFormSnapshotLike
  subscribe: (listener: () => void) => (() => void) | undefined
  set: (field: string, value: unknown) => Promise<boolean>
}

/** What one settings form currently holds. */
export interface ConfigFormSnapshotLike {
  status: 'loading' | 'ready' | 'unavailable' | string
  value: Record<string, unknown> | undefined
  writable: boolean
  revision?: number
}

/** The `configForms` service, as far as this bundle calls it. */
export interface ConfigFormsLike {
  get: (entryId: string) => ConfigFormLike
}

/** Slot registration options for a Plugins-page tab. */
export interface SlotOptions {
  name: string
  id: string
  order: number
  label: () => string
}

/** Owner props the Plugins page hands a tab. */
export interface OwnerProps {
  install?: (target: { spec: string; title: string; version: string; registry?: string }) => void
  openPackage?: (packageName: string) => void
}

/** Everything a row component needs to render and to act. */
export interface RowActions {
  busy: boolean
  picked: boolean
  onToggle: (name: string) => void
  onUpgrade: (row: OverviewRow) => void
  onSwitch: (row: OverviewRow, version: string) => void
  onApprove: (row: OverviewRow) => void
  onOpenPage?: (name: string) => void
  /** Switch a bundle's enablement through the host (`enable` / `disable` step). */
  onToggleEnabled?: (row: OverviewRow, enabled: boolean) => void
  /**
   * Whether this row is the upgrader itself.
   *
   * It is answered separately because a plugin cannot replace itself through the
   * batch job: the first thing that job does for a version change is
   * `removeBundle`, which unloads the very code that would run the install. The
   * page's own install flow is owned by its manager rather than by this plugin,
   * so it is the only route that survives.
   */
  self?: boolean
  /** The package name this row would install, for the self-update route. */
  onInstallSelf?: (row: OverviewRow, version: string) => void
  /** Force a fresh registry read for this row after its lookup failed. */
  onRetryHistory?: () => void
}
