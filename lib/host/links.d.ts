import { type ManifestLockOptions } from './lock.ts';
/** The two dependency protocols that can point at a local directory. */
export type LocalProtocol = 'link' | 'file';
/** One local dependency spec, resolved against the logical profile directory. */
export interface LocalSpec {
    /** `link:` or `file:`. */
    protocol: LocalProtocol;
    /** The text after the protocol, verbatim. */
    path: string;
    /** The absolute directory the manifest names when read from the logical profile directory. */
    target: string;
    /** Whether the path is already anchored (`/…`, `C:…`, or `~`). */
    anchored: boolean;
}
/**
 * Read a `link:`/`file:` dependency spec.
 *
 * @param spec - the manifest value.
 * @param profileDir - the logical profile directory relative specs are written for.
 * @returns the resolved target, or `undefined` for anything not a local path.
 */
export declare function localSpec(spec: string, profileDir: string): LocalSpec | undefined;
/**
 * Turn a Windows path into the forward-slash form pnpm writes.
 *
 * @param value - a path.
 * @returns the path with the platform separator replaced by `/` on Windows.
 */
export declare function toPosixPath(value: string): string;
/**
 * The absolute manifest spelling of a local target.
 *
 * @param protocol - `link:` or `file:`.
 * @param target - the absolute directory.
 * @returns the spec to store in `package.json`.
 */
export declare function absoluteSpecFor(protocol: LocalProtocol, target: string): string;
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
export declare function linkVersionFor(protocol: LocalProtocol, target: string, realProfileDir: string): string;
/** One dependency block the lockfile rewriter may change. */
export interface LockEntryEdit {
    /** Importer key; the profile itself is `.`. */
    importer: string;
    /** Dependency name. */
    name: string;
    /** The specifier the manifest currently records (used to find the right block). */
    specifier: string;
    /** New specifier, when the manifest spec itself was rewritten. */
    newSpecifier?: string;
    /** New `version`, as computed by {@link linkVersionFor}. */
    newVersion?: string;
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
export declare function rewriteLockEntry(text: string, edit: LockEntryEdit): string | undefined;
/** What one repair pass did, for the run log and for tests. */
export interface LinkRepairResult {
    /** `repaired` wrote something; `unchanged` found every link consistent. */
    status: 'unchanged' | 'repaired' | 'skipped' | 'failed';
    /** Set when nothing was attempted or a write failed. */
    reason?: 'no-profile' | 'lock-busy' | 'unreadable-manifest' | 'unreadable-lockfile' | 'write-failed' | 'link-failed';
    /** Filesystem detail for a failure. */
    detail?: string;
    /** Package names whose manifest entry, lock entry, or node_modules link changed. */
    repaired: readonly string[];
    /** Whether `package.json` was rewritten. */
    manifestChanged: boolean;
    /** Whether `pnpm-lock.yaml` was rewritten. */
    lockfileChanged: boolean;
    /** Packages whose `node_modules` link was replaced or created. */
    linksRepaired: readonly string[];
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
export declare function repairProfileLinks(dir: string | undefined, options?: ManifestLockOptions): LinkRepairResult;
/**
 * One line for the batch log.
 *
 * Mirrors the tuning line: every outcome is stated, so a reader knows whether
 * the links were already sound or what this pass changed.
 *
 * @param result - what {@link repairProfileLinks} returned.
 * @returns the log line.
 */
export declare function describeLinkRepair(result: LinkRepairResult): string;
//# sourceMappingURL=links.d.ts.map