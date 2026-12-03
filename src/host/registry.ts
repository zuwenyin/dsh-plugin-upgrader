/**
 * Registry and GitHub lookups.
 *
 * The browser half cannot reach npm reliably (CORS, private registries, tokens)
 * and cannot reach the GitHub API at all without leaking rate limits to every
 * page load, so both lookups happen here, behind a cache.
 *
 * @module dsh-plugin-upgrader/lib/registry
 */
import { compareVersions, releasePathOf, satisfiesRange } from './version.ts'
import { githubUrlOf, type PackumentLike, type RepoManifest } from './repo.ts'

/** How long one registry packument stays fresh. */
export const PACKUMENT_TTL_MS = 5 * 60 * 1000

/**
 * Registry lookups must not hang a page render.
 *
 * Raised from 10 s once the documents were measured: the largest package in a
 * normal profile (`billion-context`, 6 624 versions) is a 26 MB JSON document
 * and 10 MB even abbreviated, which takes a second on a fast mirror and much
 * longer on a busy one. A deadline that the healthy case can miss is not a
 * deadline, it is a coin flip — and its losing side was being drawn as "this
 * plugin has no version history".
 */
export const PACKUMENT_TIMEOUT_MS = 20 * 1000

/**
 * The npm registry's abbreviated document, which is what pnpm itself downloads.
 *
 * It drops the readme, the per-version tarball metadata and the maintainer
 * lists — 26 MB becomes 10 MB for `billion-context` — while keeping the three
 * fields the version list renders: `time`, `engines` and `deprecated`.
 */
const ABBREVIATED_ACCEPT = 'application/vnd.npm.install-v1+json'

/**
 * The abbreviated document also drops the fields the GitHub links need.
 *
 * `repository`, `homepage` and `bugs` are absent from
 * `application/vnd.npm.install-v1+json` — measured live on the mirror:
 * `dshmarket`'s abbreviated document has `repository: undefined` where the full
 * one carries `git+https://github.com/dsh-market/dsh-market.git`. Every row
 * therefore lost its `GH` button and every history entry its release link the
 * moment the abbreviated format was adopted.
 *
 * A document that carries none of the three fields is completed from the latest
 * manifest instead of from a second packument. Re-reading the whole document in
 * the full form was the original fix, and on `billion-context` — 6 624 versions
 * — it turned one 18 MB transfer into an 18 MB plus a 49 MB one, on every cold
 * page load, to recover three short strings. The single-version document is the
 * same information: measured on the mirror, `<name>/<version>` answers in 5–33 KB
 * and always carries `repository`. See {@link withRepositoryFields}.
 */
const FULL_ACCEPT = 'application/json'

/** Version lists are capped so one huge package cannot flood the tab. */
export const MAX_VERSIONS = 80

/**
 * How long one repository's tag list stays fresh. The GitHub API allows 60
 * unauthenticated requests an hour and one tag list costs a request per 100
 * tags, so this is deliberately much longer than the packument TTL.
 */
export const TAGS_TTL_MS = 30 * 60 * 1000

/** A failed tag lookup is retried sooner than a good one is refreshed. */
export const TAGS_RETRY_MS = 5 * 60 * 1000

/** Tag lookups must not hang a page render. */
export const TAGS_TIMEOUT_MS = 8 * 1000

/** A version manifest, as far as this module reads it. */
export interface VersionManifest extends RepoManifest {
  deprecated?: unknown
  engines?: { dsh?: unknown } | undefined
  dsh?: { engines?: { dsh?: unknown } } | undefined
  peerDependencies?: Record<string, unknown> | undefined
}

/**
 * The DSH requirement one published version declares, and where it came from.
 *
 * The host refuses to install a plugin whose declaration does not admit the
 * running runtime, so the page has to read the same declaration — from the same
 * place, in the same order — before it offers the version.
 */
export interface DshRequirement {
  /** The range as the manifest wrote it, e.g. `>=0.2.0-rc.2 <0.3.0-0`. */
  range: string
  /** Which field it came from; `engines` wins over `peerDependencies`. */
  source: 'engines' | 'peers'
  /** How many `@deepseek-ai/dsh*` peers had to match; 1 for an engine range. */
  count: number
}

/** Peer names the host's compatibility gate treats as "the DSH runtime". */
const DSH_PEER = '@deepseek-ai/dsh'
const DSH_PEER_PREFIX = '@deepseek-ai/dsh-'

/** Peer values that mean "the version this was built in", not a real range. */
const WORKSPACE_PEERS = new Set(['workspace:^', 'workspace:~', 'workspace:*'])

/**
 * Read the DSH requirement out of one published manifest.
 *
 * This mirrors the host gate exactly: `engines.dsh` decides alone when present,
 * and only otherwise do the `@deepseek-ai/dsh*` peer ranges matter. Reading them
 * in the other order would mark versions usable that the host then refuses,
 * which is the failure this whole path exists to prevent.
 *
 * @param manifest - one entry of a packument's `versions` map.
 * @returns the requirement, or `undefined` when the manifest declares none.
 */
export function dshRequirementOf(manifest: VersionManifest | undefined): DshRequirement | undefined {
  const engine = manifest?.engines?.dsh ?? manifest?.dsh?.engines?.dsh
  if (typeof engine === 'string' && engine.trim() !== '') {
    return { range: engine.trim(), source: 'engines', count: 1 }
  }
  const peers = manifest?.peerDependencies
  if (peers === null || peers === undefined || typeof peers !== 'object') return undefined
  const ranges: string[] = []
  for (const [name, value] of Object.entries(peers)) {
    if (name !== DSH_PEER && !name.startsWith(DSH_PEER_PREFIX)) continue
    if (typeof value !== 'string') continue
    const range = value.trim()
    // A workspace peer names the build tree, not a release: the host reads it as
    // "the running runtime", so it never excludes anything.
    if (range === '' || WORKSPACE_PEERS.has(range)) continue
    ranges.push(range)
  }
  if (ranges.length === 0) return undefined
  return { range: ranges.join(' '), source: 'peers', count: ranges.length }
}

/**
 * Does one published version admit a runtime version?
 *
 * @param manifest - the published manifest.
 * @param runtimeVersion - the DSH build this process is running, when known.
 * @returns `false` only when both sides are known and the range rejects the
 * runtime; `undefined` when either side is missing.
 */
export function meetsDshRequirement(
  manifest: VersionManifest | undefined,
  runtimeVersion: string | undefined,
): boolean | undefined {
  const requirement = dshRequirementOf(manifest)
  if (requirement === undefined) return undefined
  if (runtimeVersion === undefined) return undefined
  return satisfiesRange(runtimeVersion, requirement.range)
}

/** The packument fields this module reads beyond {@link PackumentLike}. */
export interface FullPackument extends PackumentLike {
  versions?: Record<string, VersionManifest | undefined> | undefined
  time?: Record<string, unknown> | undefined
}

/** One cached packument. */
export interface PackumentEntry {
  at: number
  data: unknown
  /** Set when the last attempt failed, so a later render can say why. */
  error?: string
}

/** One cached tag lookup. */
export interface TagEntry {
  at: number
  tags?: Set<string>
  error?: string
}

/**
 * How long a failed packument lookup is remembered.
 *
 * A failure has to be remembered at all: the tab rebuilds the overview on every
 * mount, and retrying a mirror that just timed out on every mount turns one
 * slow render into a permanently slow page. It is kept much shorter than a
 * successful entry, though — the failure is usually contention, not a broken
 * package, so the next open should get a fresh chance.
 */
export const PACKUMENT_RETRY_MS = 45 * 1000

/** How many package lookups may be in flight at once. */
export const PACKUMENT_CONCURRENCY = 4

/** One version line the tab renders. */
export interface VersionRow {
  version: string
  time?: string
  deprecated?: string
  engine?: string
  current: boolean
  latest: boolean
  /** A GitHub path such as `/releases/tag/v1.2.3`, relative to `repoUrl`. */
  url?: string
  /**
   * Published upstream but absent from the registry this profile installs from.
   *
   * A mirror lags the registry it copies — sometimes for hours — and a version
   * that exists on npm but not on the mirror cannot be installed at all: pnpm
   * resolves every dependency through the configured registry, so asking for it
   * fails with `ERR_PNPM_NO_MATCHING_VERSION`, and that failure takes the whole
   * command down, including unrelated packages in the same batch. Offering such
   * a version as an ordinary upgrade sets the person up for exactly that.
   */
  unavailable?: string
  /**
   * `false` when this version's declared DSH requirement excludes the runtime
   * this process is running.
   *
   * Absent — not `true` — when either side is unknown: a version whose manifest
   * declares nothing, or a host whose own version could not be read, is not
   * evidence of incompatibility. Only a range that was read and did not admit
   * the runtime sets this to `false`.
   */
  compatible?: boolean
  /** The DSH requirement behind {@link compatible}, for the tooltip. */
  requires?: string
}

/** The packument slice the tab renders. */
export interface ShapedPackument {
  latest?: string
  repoUrl?: string
  versions: VersionRow[]
  tags: Record<string, string>
  totalVersions?: number
  versionError?: string
  /** The `dist-tags.latest` that was rejected as broken, when there was one. */
  staleTag?: string
}

/**
 * Fetch one package's packument, with a short-lived cache.
 *
 * Two failure modes were measured on the npmmirror mirror, and both produced
 * the same symptom — a plugin drawn with no version history at all:
 *
 *   - the tab asks for every installed package at once, and eleven concurrent
 *     connections to the mirror time out at a 10 s deadline while the same
 *     eleven asked one at a time answer in under 1.2 s;
 *   - the largest document in a normal profile is 26 MB, so even a healthy
 *     request is slow enough to lose that race.
 *
 * The abbreviated document cuts the transfer, the deadline was raised, and a
 * timeout is retried once — a `UND_ERR_CONNECT_TIMEOUT` is contention on the
 * socket, not a verdict about the package.
 *
 * @param base - registry base URL.
 * @param packageName - package name.
 * @param cache - shared cache.
 * @param force - bypass a fresh cache entry.
 * @returns the document or a reason.
 */
export async function fetchPackument(
  base: string,
  packageName: string,
  cache: Map<string, PackumentEntry>,
  force: boolean,
): Promise<{ data?: unknown; error?: string }> {
  const key = `${base}|${packageName}`
  const hit = cache.get(key)
  if (force !== true && hit !== undefined) {
    // A remembered failure is served only within its own, shorter window.
    if (hit.error === undefined && Date.now() - hit.at < PACKUMENT_TTL_MS) return { data: hit.data }
    if (hit.error !== undefined && Date.now() - hit.at < PACKUMENT_RETRY_MS) return { error: hit.error }
  }
  const url = `${base}/${packageName.startsWith('@') ? '@' + encodeURIComponent(packageName.slice(1)) : encodeURIComponent(packageName)}`
  let lastError = 'registry unreachable'
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { accept: ABBREVIATED_ACCEPT },
        signal: AbortSignal.timeout(PACKUMENT_TIMEOUT_MS),
      })
      if (!response.ok) {
        // A missing package is a verdict, not contention: do not retry it.
        const error = `registry ${response.status}${response.status === 404 ? ' (not found)' : ''}`
        cache.set(key, { at: Date.now(), data: undefined, error })
        return { error }
      }
      let data: unknown = await response.json()
      if (dropsRepositoryFields(data) === true) {
        // The abbreviated format hid the repository fields; ask for them from
        // the one manifest that carries them instead of re-reading everything.
        data = await withRepositoryFields(url, data)
      }
      cache.set(key, { at: Date.now(), data })
      return { data }
    } catch (error) {
      lastError = `registry unreachable: ${describeFetchError(error)}`
    }
  }
  cache.set(key, { at: Date.now(), data: undefined, error: lastError })
  return { error: lastError }
}

/**
 * Does this packument lack every field the GitHub links read?
 *
 * The abbreviated document omits `repository`, `homepage` and `bugs` outright —
 * the keys are simply not present. A full document from a package that genuinely
 * publishes no repository still carries one of them as `undefined` at worst on
 * the top level and never as a *missing* key across all three when any version
 * declares one, so "no key anywhere" is the abbreviated signature. Checking the
 * top level plus the latest manifest keeps a repository-less package from
 * triggering the second request forever.
 *
 * @param data - the parsed document.
 * @returns whether asking for the latest manifest could add the fields.
 */
function dropsRepositoryFields(data: unknown): boolean {
  if (data === null || typeof data !== 'object') return false
  const record = data as Record<string, unknown>
  if (record.repository !== undefined || record.homepage !== undefined || record.bugs !== undefined) {
    return false
  }
  const versions = record.versions
  if (versions === null || typeof versions !== 'object') return false
  const tags = record['dist-tags']
  const latest = tags !== null && typeof tags === 'object' ? (tags as Record<string, unknown>).latest : undefined
  const candidates =
    typeof latest === 'string' && typeof (versions as Record<string, unknown>)[latest] === 'object'
      ? [(versions as Record<string, unknown>)[latest]]
      : Object.values(versions as Record<string, unknown>).slice(0, 5)
  const manifests = candidates.filter(
    (candidate): candidate is Record<string, unknown> => candidate !== null && typeof candidate === 'object',
  )
  if (manifests.length === 0) return false
  return manifests.every(
    (manifest) =>
      manifest.repository === undefined && manifest.homepage === undefined && manifest.bugs === undefined,
  )
}

/**
 * Complete an abbreviated document with the repository fields, cheaply.
 *
 * Only the latest manifest is needed: {@link repoUrlOf} reads the repository
 * from `dist-tags.latest`'s manifest, and every row link is derived from that
 * one URL. So the second request asks the registry for `/<name>/<latest>`
 * alone — a few kilobytes — rather than for the whole packument again.
 *
 * The difference is not academic. `billion-context` publishes 6 624 versions:
 * its abbreviated document measured 18 MB and its full one 49 MB on the mirror,
 * and the old code paid both on every cold page load to recover three strings.
 * The single-version document for the same package is 5 KB and carries the same
 * `repository`.
 *
 * A failure here is not fatal — the version list still renders, only the links
 * stay missing — so the abbreviated document is returned untouched.
 *
 * @param url - the packument URL, so the version document is its sibling.
 * @param data - the abbreviated document, already parsed.
 * @returns the document with the fields merged in, or the original.
 */
async function withRepositoryFields(url: string, data: unknown): Promise<unknown> {
  const record = data as Record<string, unknown>
  const tags = record['dist-tags']
  const latest = tags !== null && typeof tags === 'object' ? (tags as Record<string, unknown>).latest : undefined
  // Without a `latest` there is no manifest to ask for, and no row would link.
  if (typeof latest !== 'string' || latest === '') return data
  try {
    const response = await fetch(`${url}/${encodeURIComponent(latest)}`, {
      headers: { accept: FULL_ACCEPT },
      signal: AbortSignal.timeout(PACKUMENT_TIMEOUT_MS),
    })
    if (!response.ok) return data
    const manifest = (await response.json()) as Record<string, unknown> | null
    if (manifest === null || typeof manifest !== 'object') return data
    const patch: Record<string, unknown> = {}
    for (const field of ['repository', 'homepage', 'bugs'] as const) {
      // The top level is what `githubUrlOf` reads first, so it is filled from
      // the manifest that owns it. An existing key is never overwritten.
      if (record[field] === undefined && manifest[field] !== undefined) patch[field] = manifest[field]
    }
    if (Object.keys(patch).length === 0) return data
    // The manifest itself is merged too: `shapePackument` reads the version's
    // own `repository`, and a row whose manifest lacks it falls back to the top
    // level, which the patch now fills. Keeping both costs nothing.
    const versions = record.versions
    const merged =
      versions !== null && typeof versions === 'object'
        ? {
            ...(versions as Record<string, unknown>),
            [latest]: { ...((versions as Record<string, unknown>)[latest] as object | undefined), ...patch },
          }
        : versions
    return { ...record, ...patch, ...(merged === undefined ? {} : { versions: merged }) }
  } catch {
    return data
  }
}

/**
 * Say what actually failed, not just that `fetch` did.
 *
 * Node reports every transport fault as `TypeError: fetch failed` and hangs the
 * reason off `cause`; without unwrapping it, a DNS rejection, a refused
 * connection and a socket timeout all read the same in the tab, which is the
 * difference between "try again" and "this registry is wrong".
 *
 * @param error - whatever `fetch` threw.
 * @returns a sentence with the underlying cause and code.
 */
function describeFetchError(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const cause = (error as { cause?: unknown }).cause
  if (cause === undefined || cause === null) {
    return error.name === 'Error' ? error.message : `${error.name}: ${error.message}`
  }
  const record = cause as { code?: unknown; message?: unknown }
  const code = typeof record.code === 'string' ? record.code : undefined
  const message = typeof record.message === 'string' ? record.message : String(cause)
  if (code !== undefined) return `${code}: ${message}`
  return message === '' ? error.message : message
}

/**
 * Read a repository's tag names from the GitHub API.
 *
 * The git ref advertisement (`/info/refs?service=git-upload-pack`) would avoid
 * the rate limit but stalls for most repositories behind this network, while the
 * REST list answers in well under a second. Only the first page is read: the
 * version list itself is capped at 80 newest rows, and tags are ordered newest
 * first, so a repository with more than 100 tags still resolves every row that
 * can be shown.
 *
 * @param repoUrl - the repository URL.
 * @param at - the time the lookup started.
 * @returns the outcome.
 */
export async function fetchTags(repoUrl: string, at: number): Promise<TagEntry> {
  const match = /^https?:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/.exec(repoUrl)
  if (match === null) return { error: 'not a github repository', at }
  const [, owner, repo] = match
  try {
    const response = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/tags?per_page=100`,
      {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'dsh-plugin-upgrader' },
        signal: AbortSignal.timeout(TAGS_TIMEOUT_MS),
      },
    )
    if (!response.ok) {
      const suffix = response.status === 403 || response.status === 429 ? ' (rate limited)' : ''
      return { error: `github ${response.status}${suffix}`, at }
    }
    const list: unknown = await response.json()
    if (!Array.isArray(list)) return { error: 'github returned no tag list', at }
    const tags = new Set<string>()
    for (const entry of list as { name?: unknown }[]) {
      if (typeof entry?.name === 'string') tags.add(entry.name)
    }
    return { tags, at }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { error: `github unreachable: ${message}`, at }
  }
}

/**
 * The tag names of a repository, cached.
 *
 * A tag list is the only way to know whether `/releases/tag/v<version>` exists.
 * A failed lookup is cached too, but for less time: the tab must still render
 * (with repository-level links) while GitHub is rate limiting.
 *
 * A rate limit is not per repository, so once GitHub says 403 the rest of the
 * page load stops asking. Measured here: `api.github.com` answered 403 to every
 * unauthenticated request, and ten installed packages meant ten useless round
 * trips costing 0.19–2.08 s each on the cold path — the whole tag column was
 * empty AND the page was slow. The breaker is stored in the same cache under a
 * key no repository URL can collide with, so it expires on the same timer as an
 * ordinary failure and a later press of "check for updates" tries again.
 *
 * @param repoUrl - the repository URL.
 * @param cache - shared cache.
 * @param force - bypass a fresh cache entry.
 * @returns the tag names, or `undefined` when unknown.
 */
export async function cachedTags(
  repoUrl: string,
  cache: Map<string, TagEntry>,
  force: boolean,
): Promise<Set<string> | undefined> {
  const hit = cache.get(repoUrl)
  if (hit !== undefined && force !== true) {
    const ttl = hit.tags === undefined ? TAGS_RETRY_MS : TAGS_TTL_MS
    if (Date.now() - hit.at < ttl) return hit.tags
  }
  const breaker = cache.get(GITHUB_BREAKER_KEY)
  if (breaker !== undefined && breaker.error !== undefined && Date.now() - breaker.at < TAGS_RETRY_MS) {
    /*
     * Deliberately not exempted from `force`. A rate limit is an hourly quota,
     * not a transient fault: pressing "check for updates" would spend the same
     * ten round trips only to be refused ten times. The per-repository failures
     * below ARE cleared by `force`, because those can genuinely be transient;
     * this one clears itself when the window expires.
     */
    // "Someone is already asking" is not something a row should report; "GitHub
    // refused us" is, because it explains why the column is empty.
    if (breaker.error !== TAGS_PROBE_IN_FLIGHT) cache.set(repoUrl, { error: breaker.error, at: breaker.at })
    return undefined
  }
  /*
   * Claim the one probe BEFORE awaiting. Four rows start at once, so without a
   * reservation all four pass the check above while it is still empty and all
   * four get refused — measured: 8 requests instead of 1 on the first page load
   * and 4 instead of 1 afterwards. Whichever lookup finishes first replaces this
   * placeholder with the real answer, or removes it when it turns out that
   * GitHub was reachable after all.
   */
  const reserved = breaker === undefined || breaker.error === undefined
  if (reserved) cache.set(GITHUB_BREAKER_KEY, { error: TAGS_PROBE_IN_FLIGHT, at: Date.now() })
  const outcome = await fetchTags(repoUrl, Date.now())
  cache.set(repoUrl, outcome)
  if (outcome.error !== undefined && isRateLimit(outcome.error)) {
    cache.set(GITHUB_BREAKER_KEY, { error: outcome.error, at: outcome.at })
  } else if (reserved || cache.get(GITHUB_BREAKER_KEY)?.error === TAGS_PROBE_IN_FLIGHT) {
    // GitHub answered, so there is nothing to break on.
    cache.delete(GITHUB_BREAKER_KEY)
  }
  return outcome.tags
}

/**
 * The placeholder a lookup leaves while its request is on the wire.
 *
 * Its own value rather than a flag on the entry, so a lookup that finds it can
 * tell "someone is asking right now" from "GitHub refused us".
 */
const TAGS_PROBE_IN_FLIGHT = 'github probe in flight'

/**
 * Is this failure GitHub turning the whole client away?
 *
 * A 404 or a malformed repository URL is one repository's problem and must not
 * silence the others; only a rate limit (or an outright block) is global.
 *
 * @param error - the recorded failure.
 * @returns whether further requests in this round are pointless.
 */
function isRateLimit(error: string): boolean {
  return /\bgithub (403|429)\b/.test(error) || error.includes('rate limited')
}

/** The cache key the GitHub rate-limit breaker lives under. Repo URLs are http(s). */
const GITHUB_BREAKER_KEY = 'github:rate-limited'

/** The registry every mirror copies, used to answer "does this version exist at all". */
export const UPSTREAM_REGISTRY = 'https://registry.npmjs.org'

/**
 * Find versions that exist upstream but are missing from the configured registry.
 *
 * A mirror lags the registry it copies, sometimes for hours. The lag is invisible
 * from the mirror's own document — it simply does not list the version — so a
 * profile pointed at a mirror sees an older `latest` and no hint that anything is
 * missing. That matters because a version which is absent from the configured
 * registry cannot be installed at all: pnpm resolves every dependency through it,
 * and `ERR_PNPM_NO_MATCHING_VERSION` fails the whole command, taking unrelated
 * packages in the same batch down with it.
 *
 * Only versions ABOVE the given floor are reported: an old version the mirror
 * never carried is not something the tab would offer, and listing it would bury
 * the one line that matters.
 *
 * @param base - the registry the profile installs from.
 * @param packageName - package name.
 * @param above - report only versions greater than this one.
 * @param cache - shared cache.
 * @param force - bypass a fresh cache entry.
 * @param known - the mirror document the caller already read, if it has one.
 * @returns the missing versions, newest first.
 */
export async function versionsMissingFromMirror(
  base: string,
  packageName: string,
  above: string | undefined,
  cache: Map<string, PackumentEntry>,
  force: boolean,
  known?: unknown,
): Promise<string[]> {
  // The upstream registry is the configured one: nothing can be missing.
  if (base.replace(/\/+$/, '') === UPSTREAM_REGISTRY) return []
  // Callers hold the mirror document already; asking again would be a second
  // full transfer per package on every forced check, which is the slow path
  // people press precisely because it is slow.
  const { data } = known === undefined ? await fetchPackument(base, packageName, cache, force) : { data: known }
  const local = (data as { versions?: Record<string, unknown> } | undefined)?.versions ?? {}
  const tagNames = (data as { 'dist-tags'?: unknown } | undefined)?.['dist-tags']
  const localLatest =
    tagNames !== null && typeof tagNames === 'object' ? (tagNames as Record<string, unknown>).latest : undefined

  // A mirror that already carries upstream's `latest` is not behind in the way
  // that matters: `latest` is what the tab offers and what pnpm installs, and a
  // mirror serves a version only after copying it. Asking the cheap endpoint
  // first is what keeps a page load off the 17 MB document below.
  //
  // Measured on this machine: all nine installed packages report the same
  // `latest` from npmmirror and from npmjs.org, and the nine dist-tags
  // documents together are 20 KB and 2.5 s, against 17 MB and 9.1 s for the
  // full upstream packuments they replace.
  const upstreamLatest = await upstreamLatestVersion(packageName, cache, force)
  // Unreadable upstream is reported as no gap, never as every version missing.
  if (upstreamLatest === undefined) return []
  if (typeof localLatest === 'string' && upstreamLatest === localLatest) return []

  const { data: upstream } = await fetchPackument(UPSTREAM_REGISTRY, packageName, cache, force)
  if (upstream === undefined) return []
  const remote = (upstream as { versions?: Record<string, unknown> }).versions ?? {}
  const missing: string[] = []
  for (const version of Object.keys(remote)) {
    if (Object.hasOwn(local, version)) continue
    if (above !== undefined && compareVersions(version, above) <= 0) continue
    missing.push(version)
  }
  missing.sort((left, right) => compareVersions(right, left))
  return missing
}

/**
 * The `latest` tag upstream points at, without reading the whole document.
 *
 * `/-/package/<name>/dist-tags` answers the one string this needs in a few
 * hundred bytes, where the packument carries every version manifest ever
 * published. It is cached on the same map, under its own key, so a package's
 * gap check does not collide with its packument entry.
 *
 * @param packageName - package name.
 * @param cache - shared cache.
 * @param force - bypass a fresh cache entry.
 * @returns the version `latest` names, or `undefined` when unreadable.
 */
async function upstreamLatestVersion(
  packageName: string,
  cache: Map<string, PackumentEntry>,
  force: boolean,
): Promise<string | undefined> {
  const key = `${UPSTREAM_REGISTRY}|dist-tags|${packageName}`
  const hit = cache.get(key)
  if (force !== true && hit !== undefined) {
    if (hit.error === undefined && Date.now() - hit.at < PACKUMENT_TTL_MS) return hit.data as string
    if (hit.error !== undefined && Date.now() - hit.at < PACKUMENT_RETRY_MS) return undefined
  }
  const url = `${UPSTREAM_REGISTRY}/-/package/${packageName.startsWith('@') ? '@' + encodeURIComponent(packageName.slice(1)) : encodeURIComponent(packageName)}/dist-tags`
  try {
    const response = await fetch(url, {
      headers: { accept: FULL_ACCEPT },
      signal: AbortSignal.timeout(PACKUMENT_TIMEOUT_MS),
    })
    if (!response.ok) {
      const error = `registry ${response.status}`
      cache.set(key, { at: Date.now(), data: undefined, error })
      return undefined
    }
    const body = (await response.json()) as Record<string, unknown> | null
    const latest = body !== null && typeof body === 'object' ? body.latest : undefined
    if (typeof latest !== 'string' || latest === '') {
      cache.set(key, { at: Date.now(), data: undefined, error: 'no latest tag' })
      return undefined
    }
    cache.set(key, { at: Date.now(), data: latest })
    return latest
  } catch {
    cache.set(key, { at: Date.now(), data: undefined, error: 'registry unreachable' })
    return undefined
  }
}

/**
 * How long a reachability probe waits before calling a source unreachable.
 *
 * The harness's own registry probe uses 1500 ms, but it can afford to: it runs
 * against the two addresses it already knows and only picks a default. A user
 * clicking "test" here may be typing a private registry address on a slow link,
 * and the two paths are raced, so the deadline bounds the whole probe rather
 * than each request. 5 s is long enough for a genuinely slow mirror to answer and
 * short enough that a spinner never becomes the answer.
 */
export const PROBE_TIMEOUT_MS = 5000

/** What a reachability probe found. */
export interface ProbeResult {
  /** Whether the source answered with a 2xx. */
  ok: boolean
  /** One sentence for the tab: the status, or what failed. */
  detail: string
  /** Round-trip time in milliseconds, when the request completed. */
  ms?: number
}

/**
 * Ask one registry whether it is reachable right now.
 *
 * A registry's `/-/ping` endpoint is the cheapest thing it serves, and both the
 * public registry and the mainland mirror implement it; a source that is not an
 * npm registry still answers the bare root, so a failed ping falls back to the
 * root rather than declaring a working mirror broken.
 *
 * The answer must not carry the package-specific wording `fetchPackument` uses
 * ("not found" would be a lie — the probe asks for no package), but it must
 * carry the same underlying cause, because "unreachable" alone does not tell a
 * user whether they typed the address wrong or their network is down.
 *
 * @param base - the registry address to probe.
 * @returns whether it answered, and what to show the user.
 */
export async function probeRegistry(base: string): Promise<ProbeResult> {
  const root = base.trim().replace(/\/+$/, '')
  if (root === '') return { ok: false, detail: 'no address' }
  /*
   * Two paths, asked at the same time: the npm ping endpoint most registries
   * serve, and the bare root. They are NOT asked in sequence, because they are
   * not equally fast — registry.npmmirror.com answers `/-/ping` in 3 to 15
   * seconds on this network while its root answers in a quarter of a second.
   * A sequential ping-then-root probe therefore spent the whole deadline on the
   * slow path and called a perfectly usable mirror unreachable, which is the one
   * wrong answer that matters here: the mirror is what this feature exists for.
   * Racing them means the cheap answer wins, and a failure still costs one
   * deadline instead of two.
   */
  const targets = [`${root}/-/ping`, `${root}/`]
  const startedAt = Date.now()
  const answers = new Array<ProbeResult | undefined>(targets.length)
  const firstGood = new Promise<ProbeResult | undefined>((resolve) => {
    let outstanding = targets.length
    targets.forEach((target, index) => {
      void probeOne(target, startedAt).then((answer) => {
        answers[index] = answer
        if (answer.ok) {
          resolve(answer)
          return
        }
        outstanding -= 1
        if (outstanding === 0) resolve(undefined)
      })
    })
  })
  const winner = await firstGood
  if (winner !== undefined) return winner
  /*
   * Nothing answered. Report the most specific cause available: a status line
   * ("HTTP 503" — the host is up and unhappy) says more than a timeout, and a
   * timeout says more than a bare network error. Picking the specific one is the
   * whole reason the probe reports a cause at all.
   */
  const settled = answers.filter((answer): answer is ProbeResult => answer !== undefined)
  const ranked = settled.find((answer) => answer.detail.startsWith('HTTP '))
    ?? settled.find((answer) => !answer.detail.startsWith('timed out'))
    ?? settled[0]
  return ranked ?? { ok: false, detail: 'registry unreachable' }
}

/**
 * Ask one path on one registry whether it answers.
 *
 * @param target - the exact URL to fetch.
 * @param startedAt - when the probe began, so the reported latency is the whole
 *   probe's, not this one request's.
 * @returns the answer, never a rejection.
 */
async function probeOne(target: string, startedAt: number): Promise<ProbeResult> {
  try {
    const response = await fetch(target, {
      headers: { accept: FULL_ACCEPT },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (response.ok) return { ok: true, detail: `HTTP ${response.status}`, ms: Date.now() - startedAt }
    /*
     * A reachable registry that refuses this path is not unreachable; the other
     * path still gets its chance.
     */
    return { ok: false, detail: `HTTP ${response.status}` }
  } catch (error) {
    return { ok: false, detail: probeFailure(error) }
  }
}

/**
 * Describe why one probe attempt produced no answer.
 *
 * @param error - whatever `fetch` threw.
 * @returns the cause, in the same terms the rest of the tab uses.
 */
function probeFailure(error: unknown): string {
  /*
   * `AbortSignal.timeout` rejects with a DOMException whose message is the
   * opaque "The operation was aborted due to timeout". The probe knows its own
   * deadline, so it can say what actually happened.
   */
  const name = error instanceof Error ? error.name : ''
  if (name === 'TimeoutError' || name === 'AbortError') return `timed out after ${PROBE_TIMEOUT_MS} ms`
  return describeFetchError(error)
}

/**
 * Trim one packument down to what the tab renders.
 *
 * `dist-tags.latest` is normally the newest stable release, and it is trusted as
 * is — a prerelease above it must NOT become "latest", or every `-next` build
 * would advertise itself over the stable line. The one case it cannot be
 * trusted is a tag that sorts *below the version already installed*: that is not
 * a release decision, it is a broken tag. npmmirror serves
 * `@deepseek-ai/dsh-subagent-codex` with `latest: 0.0.1-rc.1` while the profile
 * runs `0.2.1-rc.3`, which made the row claim the installed build was newer than
 * latest and offered an "upgrade" that was really a downgrade.
 *
 * @param packument - the full registry document.
 * @param installedVersion - the version in the profile.
 * @param tagNames - the repository's tag names, when known.
 * @returns the slice.
 */
export function shapePackument(
  packument: FullPackument | undefined,
  installedVersion: string | undefined,
  tagNames: ReadonlySet<string> | undefined,
  runtimeVersion?: string | undefined,
): ShapedPackument {
  const versionsRecord = packument?.versions
  if (versionsRecord === null || versionsRecord === undefined || typeof versionsRecord !== 'object') {
    return { versions: [], tags: {}, versionError: 'registry returned no versions' }
  }
  const rawTags = packument?.['dist-tags']
  const tags = rawTags !== null && rawTags !== undefined && typeof rawTags === 'object'
    ? (rawTags as Record<string, unknown>)
    : {}
  const tagged = typeof tags.latest === 'string' ? tags.latest : undefined
  const timeRecord = packument?.time !== null && packument?.time !== undefined && typeof packument.time === 'object'
    ? (packument.time as Record<string, unknown>)
    : {}
  const names = Object.keys(versionsRecord)
  const taggedManifest = tagged === undefined ? undefined : versionsRecord[tagged]
  const repoUrl = githubUrlOf(packument, taggedManifest)
  const rows: VersionRow[] = names.map((version) => {
    const manifest = versionsRecord[version] ?? {}
    const engine = manifest?.engines?.dsh ?? manifest?.dsh?.engines?.dsh
    const requirement = dshRequirementOf(manifest)
    const compatible = meetsDshRequirement(manifest, runtimeVersion)
    return {
      version,
      time: typeof timeRecord[version] === 'string' ? (timeRecord[version] as string) : undefined,
      deprecated: typeof manifest.deprecated === 'string' ? manifest.deprecated : undefined,
      engine: typeof engine === 'string' ? engine : undefined,
      current: version === installedVersion,
      latest: false,
      url: repoUrl === undefined ? undefined : releasePathOf(tagNames, version),
      ...(compatible === false ? { compatible: false } : {}),
      ...(requirement === undefined ? {} : { requires: requirement.range }),
    }
  })
  rows.sort((left, right) => compareVersions(right.version, left.version))
  /** A tag below what is already installed is broken, not a release channel. */
  const broken =
    tagged !== undefined &&
    installedVersion !== undefined &&
    compareVersions(tagged, installedVersion) < 0
  let newest = tagged
  if (broken) {
    // Recover the real head of the line: the highest version above the
    // installed one, preferring a stable release over a prerelease.
    const above = rows.filter((row) => compareVersions(row.version, installedVersion as string) > 0)
    const stable = above.find((row) => !row.version.includes('-'))
    newest = (stable ?? above[0])?.version ?? tagged
  }
  for (const row of rows) row.latest = row.version === newest
  const kept = rows.slice(0, MAX_VERSIONS)
  const currentRow = rows.find((row) => row.current)
  if (currentRow !== undefined && !kept.includes(currentRow)) kept.push(currentRow)
  return {
    latest: newest,
    repoUrl,
    versions: kept,
    tags: Object.fromEntries(
      Object.entries(tags).filter((entry): boolean => typeof entry[1] === 'string'),
    ) as Record<string, string>,
    totalVersions: rows.length,
    ...(broken ? { staleTag: tagged } : {}),
  }
}
