/**
 * Keeping the profile's linked dependencies resolvable across a batch.
 *
 * The desktop update moved `$DSH_HOME` behind a junction (`D:\DSH` →
 * `D:\MySoftWare\DSH`). The profile is still reached through the junction, but
 * pnpm resolves paths through its real target and records `link:` entries in
 * `pnpm-lock.yaml` relative to that real directory. A relative entry written
 * for the old, logical location therefore points somewhere else once pnpm
 * reads it back: on this machine `link:../../../DeepseekHarnessWorkspace/...`
 * resolved to `D:\MySoftWare\DeepseekHarnessWorkspace\...`, which does not
 * exist.
 *
 * `pnpm add` trusts that lockfile entry for dependencies it is not changing.
 * So the next plugin upgrade (including one started from this tab) re-pointed
 * `node_modules/dsh-plugin-upgrader` at the missing directory, detached the
 * linked checkout, and the host dropped the bundle on its next reconcile — the
 * Versions tab was simply gone. Nothing in the plugin was incompatible with the
 * new DSH; the link underneath it was.
 *
 * The cure is applied before pnpm runs, inside the profile writer lock:
 *
 *   - a relative `link:`/`file:` spec in `package.json` whose logical and real
 *     resolutions disagree becomes absolute, so it means one directory to both;
 *   - the matching `pnpm-lock.yaml` entry's `specifier` and `version` are
 *     rewritten to resolve from the profile's real directory;
 *   - a dangling or wrongly-pointed `node_modules/<name>` link is replaced with
 *     one that reaches the directory the manifest names.
 *
 * When the profile path is not aliased (the common case) every resolution
 * agrees and nothing is written. When a repair is needed and cannot be applied,
 * the caller stops the batch before any pnpm run: proceeding would break the
 * link again.
 *
 * @module dsh-plugin-upgrader/host/links
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { withManifestLock, type ManifestLockOptions } from './lock.ts'

/** The two dependency protocols that can point at a local directory. */
export type LocalProtocol = 'link' | 'file'

/** One local dependency spec, resolved against the logical profile directory. */
export interface LocalSpec {
  /** `link:` or `file:`. */
  protocol: LocalProtocol
  /** The text after the protocol, verbatim. */
  path: string
  /** The absolute directory the manifest names when read from the logical profile directory. */
  target: string
  /** Whether the path is already anchored (`/…`, `C:…`, or `~`). */
  anchored: boolean
}

const LOCAL_SPEC = /^(link|file):(.*)$/su

/**
 * Expand a leading `~` the way the host's own `dependencySpec` does.
 *
 * @param value - the path after the protocol.
 * @returns the path with `~` replaced by the home directory.
 */
function expandHome(value: string): string {
  if (value === '~') return homedir()
  if (/^~[\\/]/u.test(value)) return join(homedir(), value.slice(2))
  return value
}

/**
 * Read a `link:`/`file:` dependency spec.
 *
 * @param spec - the manifest value.
 * @param profileDir - the logical profile directory relative specs are written for.
 * @returns the resolved target, or `undefined` for anything not a local path.
 */
export function localSpec(spec: string, profileDir: string): LocalSpec | undefined {
  const match = LOCAL_SPEC.exec(spec.trim())
  if (match === null) return undefined
  const protocol = match[1] as LocalProtocol
  const path = match[2] ?? ''
  if (path === '') return undefined
  const expanded = expandHome(path)
  return {
    protocol,
    path,
    target: resolve(profileDir, expanded),
    anchored: path.startsWith('~') || isAbsolute(expanded),
  }
}

/**
 * Turn a Windows path into the forward-slash form pnpm writes.
 *
 * @param value - a path.
 * @returns the path with the platform separator replaced by `/` on Windows.
 */
export function toPosixPath(value: string): string {
  return sep === '\\' ? value.split(sep).join('/') : value
}

/**
 * The absolute manifest spelling of a local target.
 *
 * @param protocol - `link:` or `file:`.
 * @param target - the absolute directory.
 * @returns the spec to store in `package.json`.
 */
export function absoluteSpecFor(protocol: LocalProtocol, target: string): string {
  return `${protocol}:${toPosixPath(target)}`
}

/**
 * The lockfile `version` pnpm must read to reach a target from its own directory.
 *
 * pnpm resolves a relative `link:` version against the real profile directory,
 * so the relative path is computed from there. A target on another drive has no
 * relative form on Windows; pnpm accepts the absolute `link:` spelling there.
 *
 * @param protocol - `link:` or `file:`.
 * @param target - the absolute directory.
 * @param realProfileDir - the profile directory after resolving links.
 * @returns the `link:`/`file:` value for the lock entry.
 */
export function linkVersionFor(protocol: LocalProtocol, target: string, realProfileDir: string): string {
  const rel = relative(realProfileDir, target)
  return `${protocol}:${rel !== '' && !isAbsolute(rel) ? toPosixPath(rel) : toPosixPath(target)}`
}

/** One dependency block the lockfile rewriter may change. */
export interface LockEntryEdit {
  /** Importer key; the profile itself is `.`. */
  importer: string
  /** Dependency name. */
  name: string
  /** The specifier the manifest currently records (used to find the right block). */
  specifier: string
  /** New specifier, when the manifest spec itself was rewritten. */
  newSpecifier?: string
  /** New `version`, as computed by {@link linkVersionFor}. */
  newVersion?: string
}

/**
 * Read a YAML scalar the way pnpm writes it: plain, single-quoted, or double-quoted.
 *
 * @param raw - the text after the colon.
 * @returns the scalar's value.
 */
function parseScalar(raw: string): string {
  const value = raw.trim()
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/gu, "'")
  }
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value)
      return typeof parsed === 'string' ? parsed : value.slice(1, -1)
    } catch {
      return value.slice(1, -1)
    }
  }
  return value
}

/**
 * Write a scalar so that YAML reads it back unchanged.
 *
 * `link:D:/...` stays plain, which is the form pnpm itself writes; paths with a
 * colon-space, a comment marker, or a leading indicator character are quoted.
 *
 * @param value - the value to write.
 * @returns the YAML spelling.
 */
function quoteScalar(value: string): string {
  const plain =
    value !== '' &&
    /^[A-Za-z0-9_./~\\-]/u.test(value) &&
    value === value.trim() &&
    !/[\r\n\t]/u.test(value) &&
    !/: | #/u.test(value) &&
    !value.endsWith(':')
  return plain ? value : `'${value.replace(/'/gu, "''")}'`
}

/**
 * Read a YAML mapping key from a line.
 *
 * @param body - one line without its line ending.
 * @returns the unquoted key, or `undefined` when the line is not a mapping key.
 */
function keyName(body: string): string | undefined {
  const trimmed = body.trim()
  if (!trimmed.endsWith(':')) return undefined
  const key = trimmed.slice(0, -1).trim()
  return key === '' ? undefined : parseScalar(key)
}

/** Split a line's content from its ending, so rewrites preserve CRLF and a missing final newline. */
function splitEol(line: string): { body: string; eol: string } {
  if (line.endsWith('\r\n')) return { body: line.slice(0, -2), eol: '\r\n' }
  if (line.endsWith('\n')) return { body: line.slice(0, -1), eol: '\n' }
  return { body: line, eol: '' }
}

/** Count the leading spaces of a line. */
function indentOf(body: string): number {
  let count = 0
  while (body[count] === ' ') count += 1
  return count
}

/**
 * Replace one scalar on a lockfile line, leaving indentation and line endings alone.
 *
 * @param line - the original line.
 * @param key - `specifier` or `version`.
 * @param value - the new value.
 * @returns the rewritten line.
 */
function replaceScalar(line: string, key: 'specifier' | 'version', value: string): string {
  const { body, eol } = splitEol(line)
  const match = /^(\s*)([A-Za-z]+):(\s*)(.*)$/u.exec(body)
  if (match === null || match[2] !== key) return line
  return `${match[1]}${match[2]}:${match[3] === '' ? ' ' : match[3]}${quoteScalar(value)}${eol}`
}

/**
 * Change one dependency's link in `pnpm-lock.yaml`.
 *
 * Only the named importer's dependency block is touched, and only when its
 * specifier is the manifest's specifier or another local path (a previous
 * partial repair may have left the specifier stale). Everything else in the
 * file stays byte for byte, including CRLF line endings and quoting.
 *
 * @param text - the lockfile's contents.
 * @param edit - which block to change and the values it should carry.
 * @returns the new contents, or `undefined` when nothing matched or nothing changed.
 */
export function rewriteLockEntry(text: string, edit: LockEntryEdit): string | undefined {
  const lines = text.split(/(?<=\n)/u)
  let inImporters = false
  let importer: string | undefined
  let section = false
  let dependency: string | undefined
  let target: { specifier?: { index: number; value: string }; version?: { index: number; value: string } } | undefined
  let matched: { specifier?: { index: number; value: string }; version?: { index: number; value: string } } | undefined

  for (let index = 0; index < lines.length; index += 1) {
    const { body } = splitEol(lines[index] ?? '')
    const trimmed = body.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const indent = indentOf(body)
    if (!inImporters) {
      if (indent === 0 && trimmed === 'importers:') inImporters = true
      continue
    }
    // The next top-level document key ends the importers section.
    if (indent === 0) break
    if (indent === 2) {
      importer = keyName(body)
      section = false
      dependency = undefined
      target = undefined
      continue
    }
    if (importer !== edit.importer) continue
    if (indent === 4) {
      const name = keyName(body)
      section = name === 'dependencies' || name === 'devDependencies' || name === 'optionalDependencies'
      dependency = undefined
      target = undefined
      continue
    }
    if (!section) continue
    if (indent === 6) {
      dependency = keyName(body)
      target = dependency === edit.name ? {} : undefined
      if (target !== undefined) matched = target
      continue
    }
    if (dependency !== edit.name || target === undefined || indent !== 8) continue
    const entry = /^(specifier|version):(\s*)(.*)$/u.exec(trimmed)
    if (entry === null) continue
    if (entry[1] === 'specifier') target.specifier = { index, value: parseScalar(entry[3] ?? '') }
    else target.version = { index, value: parseScalar(entry[3] ?? '') }
  }

  if (matched === undefined || matched.specifier === undefined) return undefined
  const current = matched.specifier.value
  if (current !== edit.specifier && !/^(?:link|file):/u.test(current)) return undefined
  const next = lines.slice()
  let changed = false
  if (edit.newSpecifier !== undefined && edit.newSpecifier !== current) {
    next[matched.specifier.index] = replaceScalar(lines[matched.specifier.index] ?? '', 'specifier', edit.newSpecifier)
    changed = true
  }
  /*
   * A hand-edited lock entry can lack its `version:` line. The specifier edit
   * collected above is still true and must not be thrown away just because
   * there is no version line to update; with nothing changed there is no
   * rewrite to return, and pnpm gets to resolve the entry itself.
   */
  if (edit.newVersion !== undefined && matched.version !== undefined && matched.version.value !== edit.newVersion) {
    next[matched.version.index] = replaceScalar(lines[matched.version.index] ?? '', 'version', edit.newVersion)
    changed = true
  }
  return changed ? next.join('') : undefined
}

/** What one repair pass did, for the run log and for tests. */
export interface LinkRepairResult {
  /** `repaired` wrote something; `unchanged` found every link consistent. */
  status: 'unchanged' | 'repaired' | 'skipped' | 'failed'
  /** Set when nothing was attempted or a write failed. */
  reason?: 'no-profile' | 'lock-busy' | 'unreadable-manifest' | 'unreadable-lockfile' | 'write-failed' | 'link-failed'
  /** Filesystem detail for a failure. */
  detail?: string
  /** Package names whose manifest entry, lock entry, or node_modules link changed. */
  repaired: readonly string[]
  /** Whether `package.json` was rewritten. */
  manifestChanged: boolean
  /** Whether `pnpm-lock.yaml` was rewritten. */
  lockfileChanged: boolean
  /** Packages whose `node_modules` link was replaced or created. */
  linksRepaired: readonly string[]
}

/** An empty result with the given status. */
function result(status: LinkRepairResult['status'], fields: Partial<LinkRepairResult> = {}): LinkRepairResult {
  return {
    status,
    repaired: [],
    manifestChanged: false,
    lockfileChanged: false,
    linksRepaired: [],
    ...fields,
  }
}

/** Turn a thrown value into a log-safe string. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Write a file through a sibling temporary and a rename, as the manifest writer does. */
function writeAtomic(path: string, text: string): void {
  const temporary = `${path}.upgrader-tmp`
  try {
    writeFileSync(temporary, text, 'utf8')
    renameSync(temporary, path)
  } catch (error) {
    try {
      rmSync(temporary, { force: true })
    } catch {
      // The failure being reported is the write itself.
    }
    throw error
  }
}

/** Compare two absolute paths, ignoring Windows' case-insensitive spelling. */
function samePath(left: string, right: string): boolean {
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

/** One manifest dependency that points at a local directory. */
interface DependencyEntry {
  section: 'dependencies' | 'devDependencies' | 'optionalDependencies'
  name: string
  spec: string
}

/** Read the dependency tables that a profile can carry. */
function dependencyEntries(manifest: Record<string, unknown>): DependencyEntry[] {
  const entries: DependencyEntry[] = []
  for (const section of ['dependencies', 'optionalDependencies', 'devDependencies'] as const) {
    const table = manifest[section]
    if (table === null || typeof table !== 'object' || Array.isArray(table)) continue
    for (const [name, spec] of Object.entries(table as Record<string, unknown>)) {
      if (typeof spec === 'string') entries.push({ section, name, spec })
    }
  }
  return entries
}

/** Create one directory link, using a junction on Windows so no elevation is needed. */
function createLink(target: string, linkPath: string): void {
  symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
}

/**
 * Make one `node_modules/<name>` entry reach its target again.
 *
 * A real directory or file is left alone (pnpm's hoisted copy is not ours to
 * replace). A missing entry is created only when `node_modules` already exists,
 * so a profile with no install at all is not half-created here.
 *
 * @param dir - the profile directory.
 * @param name - the dependency name, possibly scoped.
 * @param target - the absolute directory the manifest names.
 * @returns whether the link was created or replaced.
 */
function repairLink(dir: string, name: string, target: string): boolean {
  const modules = join(dir, 'node_modules')
  if (!existsSync(modules)) return false
  const linkPath = join(modules, ...name.split('/'))
  let stat: ReturnType<typeof lstatSync> | undefined
  try {
    stat = lstatSync(linkPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    stat = undefined
  }
  if (stat === undefined) {
    mkdirSync(dirname(linkPath), { recursive: true })
    createLink(target, linkPath)
    return true
  }
  if (!stat.isSymbolicLink()) return false
  let current: string | undefined
  try {
    current = realpathSync(linkPath)
  } catch {
    current = undefined
  }
  let wanted: string
  try {
    wanted = realpathSync(target)
  } catch {
    wanted = target
  }
  if (current !== undefined && samePath(current, wanted)) return false
  unlinkSync(linkPath)
  createLink(target, linkPath)
  return true
}

/**
 * Plan and apply the link repairs for one profile, already holding the writer lock.
 *
 * @param dir - the profile directory as the host names it (possibly through a junction).
 * @returns what was changed, or why nothing was.
 */
function repairLocked(dir: string): LinkRepairResult {
  const manifestPath = join(dir, 'package.json')
  let manifestText: string
  try {
    manifestText = readFileSync(manifestPath, 'utf8')
  } catch (error) {
    return result('skipped', { reason: 'unreadable-manifest', detail: messageOf(error) })
  }
  let manifest: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(manifestText)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('manifest is not a JSON object')
    }
    manifest = parsed as Record<string, unknown>
  } catch (error) {
    return result('skipped', { reason: 'unreadable-manifest', detail: messageOf(error) })
  }

  let realDir: string
  try {
    realDir = realpathSync(dir)
  } catch {
    realDir = resolve(dir)
  }

  const lockPath = join(dir, 'pnpm-lock.yaml')
  let lockText: string | undefined
  try {
    lockText = readFileSync(lockPath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return result('skipped', { reason: 'unreadable-lockfile', detail: messageOf(error) })
    }
  }

  const changed = new Set<string>()
  const linkTargets: { name: string; target: string }[] = []
  const entries = dependencyEntries(manifest)
  let lockChanged = false
  let specChanged = false

  for (const entry of entries) {
    const local = localSpec(entry.spec, dir)
    if (local === undefined) continue
    let isDirectory = false
    try {
      isDirectory = statSync(local.target).isDirectory()
    } catch {
      isDirectory = false
    }
    // A target that does not exist is not a link this pass can preserve; leave
    // it exactly as the manifest wrote it.
    if (!isDirectory) continue
    try {
      realpathSync(local.target)
    } catch {
      continue
    }
    linkTargets.push({ name: entry.name, target: local.target })

    let newSpec = entry.spec
    if (!local.anchored && resolve(dir, local.path) !== resolve(realDir, local.path)) {
      /*
       * The logical and real profile directories disagree about where this
       * relative path leads. An absolute spec is the only spelling that means
       * the same directory to the manifest reader (DSH resolves against the
       * logical directory) and to pnpm (which resolves against the real one).
       */
      newSpec = absoluteSpecFor(local.protocol, local.target)
      if (newSpec !== entry.spec) changed.add(entry.name)
    }
    const version = linkVersionFor(local.protocol, local.target, realDir)
    if (lockText !== undefined) {
      const updated = rewriteLockEntry(lockText, {
        importer: '.',
        name: entry.name,
        specifier: entry.spec,
        newSpecifier: newSpec,
        newVersion: version,
      })
      if (updated !== undefined) {
        lockText = updated
        lockChanged = true
        changed.add(entry.name)
      }
    }
    if (newSpec !== entry.spec) {
      specChanged = true
      const table = manifest[entry.section]
      if (table !== null && typeof table === 'object' && !Array.isArray(table)) {
        Object.assign(table as Record<string, unknown>, { [entry.name]: newSpec })
      }
    }
  }

  let manifestChanged = false
  if (specChanged) {
    try {
      writeAtomic(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`)
      manifestChanged = true
    } catch (error) {
      return result('failed', {
        reason: 'write-failed',
        detail: `package.json: ${messageOf(error)}`,
        repaired: [...changed],
      })
    }
  }

  let lockfileChanged = false
  if (lockChanged && lockText !== undefined) {
    try {
      writeAtomic(lockPath, lockText)
      lockfileChanged = true
    } catch (error) {
      return result('failed', {
        reason: 'write-failed',
        detail: `pnpm-lock.yaml: ${messageOf(error)}`,
        repaired: [...changed],
        manifestChanged,
      })
    }
  }

  const linksRepaired: string[] = []
  for (const link of linkTargets) {
    try {
      if (repairLink(dir, link.name, link.target)) {
        linksRepaired.push(link.name)
        changed.add(link.name)
      }
    } catch (error) {
      return result('failed', {
        reason: 'link-failed',
        detail: `node_modules/${link.name}: ${messageOf(error)}`,
        repaired: [...changed],
        manifestChanged,
        lockfileChanged,
        linksRepaired,
      })
    }
  }

  if (changed.size === 0) return result('unchanged')
  return result('repaired', {
    repaired: [...changed],
    manifestChanged,
    lockfileChanged,
    linksRepaired,
  })
}

/**
 * Repair the profile's local links before pnpm is allowed to touch them.
 *
 * Runs inside the profile writer lock. When the lock is held by another
 * operation nothing is read or written; when the profile is not aliased and
 * nothing disagrees the result is `unchanged` and no file is touched.
 *
 * @param dir - the profile directory, or `undefined` when the host did not say.
 * @param options - lock tuning, forwarded to {@link withManifestLock}.
 * @returns what was changed, or why nothing was.
 */
export function repairProfileLinks(
  dir: string | undefined,
  options: ManifestLockOptions = {},
): LinkRepairResult {
  if (typeof dir !== 'string' || dir.trim() === '') return result('skipped', { reason: 'no-profile' })
  const outcome = withManifestLock(dir, () => repairLocked(dir), options)
  if (outcome === undefined) return result('skipped', { reason: 'lock-busy' })
  return outcome
}

/**
 * One line for the batch log.
 *
 * Mirrors the tuning line: every outcome is stated, so a reader knows whether
 * the links were already sound or what this pass changed.
 *
 * @param result - what {@link repairProfileLinks} returned.
 * @returns the log line.
 */
export function describeLinkRepair(result: LinkRepairResult): string {
  const detail = result.detail === undefined ? '' : ` (${result.detail})`
  if (result.status === 'repaired') {
    const files: string[] = []
    if (result.manifestChanged) files.push('package.json')
    if (result.lockfileChanged) files.push('pnpm-lock.yaml')
    if (result.linksRepaired.length > 0) files.push('node_modules links')
    return `profile links: repaired ${result.repaired.join(', ')} (${files.join(', ')})`
  }
  if (result.status === 'unchanged') return 'profile links: already resolve'
  if (result.status === 'skipped') {
    return `profile links: left alone — ${result.reason ?? 'skipped'}${detail}`
  }
  return `profile links: could not repair${result.repaired.length > 0 ? ` ${result.repaired.join(', ')}` : ''} — ${result.reason ?? 'failed'}${detail}`
}
