import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'

import { LOCK_FILE } from '../src/host/lock.ts'
import {
  absoluteSpecFor,
  describeLinkRepair,
  linkVersionFor,
  localSpec,
  repairProfileLinks,
  rewriteLockEntry,
  toPosixPath,
} from '../src/host/links.ts'

/** No waiting: these tests must never sleep on a lock. */
const nowait = { waitMs: 0 } as const

/** A directory link that works without elevation on both platforms. */
function aliasDir(target: string, link: string): void {
  symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir')
}

/** Make a profile directory reachable through a path whose parent depth differs from its real one. */
function profileDir(): string {
  return mkdtempSync(join(tmpdir(), 'dsh-pu-links-'))
}

/**
 * A profile whose `$DSH_HOME` is an alias of a directory one level deeper.
 *
 * The layout copies the machine this bug was found on: `D:\DSH` was a junction
 * to `D:\MySoftWare\DSH`, so the logical `..\..\..\DeepseekHarnessWorkspace`
 * and the real `..\..\..\DeepseekHarnessWorkspace` reach different places.
 */
function fixture(): {
  base: string
  target: string
  profile: string
  realProfile: string
  wrongTarget: string
  cleanup: () => void
} {
  const base = profileDir()
  const realRoot = join(base, 'MySoftWare', 'DSH')
  const realProfile = join(realRoot, 'profiles', 'desktop')
  mkdirSync(realProfile, { recursive: true })
  mkdirSync(join(realProfile, 'node_modules'), { recursive: true })
  const target = join(base, 'Workspace', 'linked-pkg')
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, 'package.json'), JSON.stringify({ name: 'linked-pkg', version: '1.0.0' }), 'utf8')
  aliasDir(realRoot, join(base, 'DSH'))
  return {
    base,
    target,
    profile: join(base, 'DSH', 'profiles', 'desktop'),
    realProfile,
    wrongTarget: join(base, 'MySoftWare', 'Workspace', 'linked-pkg'),
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  }
}

/** The `version:` line of one dependency in a lockfile. */
function lockVersion(lock: string, name: string): string | undefined {
  const lines = lock.split(/\r?\n/u)
  const at = lines.findIndex((line) => line.trim() === `${name}:`)
  if (at < 0) return undefined
  for (const line of lines.slice(at + 1, at + 4)) {
    const match = /^\s*version:\s*(.+)$/u.exec(line)
    if (match !== null) return match[1]
  }
  return undefined
}

/** The `specifier:` line of one dependency in a lockfile. */
function lockSpecifier(lock: string, name: string): string | undefined {
  const lines = lock.split(/\r?\n/u)
  const at = lines.findIndex((line) => line.trim() === `${name}:`)
  if (at < 0) return undefined
  for (const line of lines.slice(at + 1, at + 4)) {
    const match = /^\s*specifier:\s*(.+)$/u.exec(line)
    if (match !== null) return match[1]
  }
  return undefined
}

/** A lockfile shaped like pnpm 11's, with one linked dependency. */
function lockfile(name: string, specifier: string, version: string): string {
  return [
    "lockfileVersion: '9.0'",
    '',
    'settings:',
    '  autoInstallPeers: false',
    '  excludeLinksFromLockfile: false',
    '',
    'importers:',
    '',
    '  .:',
    '    dependencies:',
    "      '@scope/other':",
    '        specifier: 1.2.3',
    '        version: 1.2.3',
    `      ${name}:`,
    `        specifier: ${specifier}`,
    `        version: ${version}`,
    '      z-other:',
    '        specifier: 4.5.6',
    '        version: 4.5.6',
    '',
    'packages:',
    '',
    "  '@scope/other@1.2.3':",
    '    resolution: {integrity: sha512-other}',
    '',
  ].join('\n')
}

/** Write the manifest and lockfile for a linked dependency. */
function writeProfile(
  where: { profile: string; target: string },
  options: {
    spec: string
    lockSpecifier: string
    lockVersion: string
    linkTo?: string
  },
): void {
  writeFileSync(
    join(where.profile, 'package.json'),
    `${JSON.stringify(
      {
        name: 'dsh-profile-desktop',
        private: true,
        dependencies: { 'linked-pkg': options.spec, 'other-pkg': '1.2.3' },
        dsh: { profile: { bundles: ['linked-pkg'] } },
      },
      undefined,
      2,
    )}\n`,
    'utf8',
  )
  writeFileSync(
    join(where.profile, 'pnpm-lock.yaml'),
    lockfile('linked-pkg', options.lockSpecifier, options.lockVersion),
    'utf8',
  )
  if (options.linkTo !== undefined) {
    const link = join(where.profile, 'node_modules', 'linked-pkg')
    if (existsSync(link) || isLink(link)) rmSync(link, { recursive: false, force: true })
    aliasDir(options.linkTo, link)
  }
}

/** Whether a path is a link, even when its target is gone (`existsSync` is then false). */
function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}

test('local specs resolve relative paths against the logical profile directory', () => {
  const root = join(tmpdir(), 'dsh-pu-links-pure')
  const profile = join(root, 'DSH', 'profiles', 'desktop')
  const target = join(root, 'work', 'pkg')
  const absolute = localSpec(`link:${toPosixPath(target)}`, toPosixPath(profile))
  assert.equal(absolute?.protocol, 'link')
  assert.equal(absolute?.anchored, true)
  assert.equal(absolute?.target, target)

  const relativeSpec = localSpec('link:../../../work/pkg', profile)
  assert.equal(relativeSpec?.anchored, false)
  assert.equal(relativeSpec?.target, target)

  const fileSpec = localSpec('file:./local', profile)
  assert.equal(fileSpec?.protocol, 'file')
  assert.equal(fileSpec?.target, join(profile, 'local'))

  for (const registry of ['^1.2.3', '1.2.3', 'npm:other@1.0.0', 'git+https://example.com/x.git', '']) {
    assert.equal(localSpec(registry, profile), undefined, registry)
  }
})

test('the lock version is relative to the real profile directory', () => {
  const root = join(tmpdir(), 'dsh-pu-links-pure')
  const realProfile = join(root, 'MySoftWare', 'DSH', 'profiles', 'desktop')
  const target = join(root, 'Workspace', 'linked-pkg')
  const version = linkVersionFor('link', target, realProfile)
  assert.equal(version, `link:${toPosixPath(relative(realProfile, target))}`)
  assert.equal(resolve(realProfile, version.slice('link:'.length)), target)

  // A target inside the profile needs no `..` segments.
  assert.equal(linkVersionFor('link', `${realProfile}/local`, realProfile), 'link:local')
  // Different drives on Windows cannot be relative; the absolute spelling stays usable.
  if (process.platform === 'win32') {
    assert.equal(linkVersionFor('link', 'Z:/pkg', 'C:/DSH/profiles/desktop'), 'link:Z:/pkg')
  }
})

test('rewriteLockEntry changes only the named block and keeps the rest byte for byte', () => {
  const before = lockfile('linked-pkg', 'link:D:/work/pkg', 'link:../../../work/pkg')
  const after = rewriteLockEntry(before, {
    importer: '.',
    name: 'linked-pkg',
    specifier: 'link:D:/work/pkg',
    newSpecifier: 'link:E:/work/pkg',
    newVersion: 'link:../../../../work/pkg',
  })
  assert.notEqual(after, undefined)
  assert.equal(lockSpecifier(after ?? '', 'linked-pkg'), 'link:E:/work/pkg')
  assert.equal(lockVersion(after ?? '', 'linked-pkg'), 'link:../../../../work/pkg')
  assert.match(after ?? '', /'@scope\/other':\n {8}specifier: 1\.2\.3\n {8}version: 1\.2\.3\n/u)
  assert.match(after ?? '', /z-other:\n {8}specifier: 4\.5\.6\n {8}version: 4\.5\.6\n/u)
})

test('rewriteLockEntry refuses a registry entry whose specifier disagrees', () => {
  const before = lockfile('linked-pkg', '^1.2.3', '1.2.3')
  assert.equal(
    rewriteLockEntry(before, {
      importer: '.',
      name: 'linked-pkg',
      specifier: 'link:D:/work/pkg',
      newVersion: 'link:../../../../work/pkg',
    }),
    undefined,
  )
})

test('rewriteLockEntry accepts a stale local specifier from an earlier partial repair', () => {
  const before = lockfile('linked-pkg', 'link:../../../work/pkg', 'link:../../../work/pkg')
  const after = rewriteLockEntry(before, {
    importer: '.',
    name: 'linked-pkg',
    specifier: 'link:D:/work/pkg',
    newSpecifier: 'link:D:/work/pkg',
    newVersion: 'link:../../../../work/pkg',
  })
  assert.equal(lockSpecifier(after ?? '', 'linked-pkg'), 'link:D:/work/pkg')
  assert.equal(lockVersion(after ?? '', 'linked-pkg'), 'link:../../../../work/pkg')
})

test('rewriteLockEntry keeps CRLF and returns undefined when nothing changes', () => {
  const before = lockfile('linked-pkg', 'link:D:/work/pkg', 'link:../../../work/pkg').replaceAll('\n', '\r\n')
  const after = rewriteLockEntry(before, {
    importer: '.',
    name: 'linked-pkg',
    specifier: 'link:D:/work/pkg',
    newVersion: 'link:../../../../work/pkg',
  })
  assert.notEqual(after, undefined)
  assert.equal((after ?? '').includes('\r\n'), true)
  assert.equal(/(?<!\r)\n/u.test(after ?? ''), false)
  assert.equal(
    rewriteLockEntry(after ?? '', {
      importer: '.',
      name: 'linked-pkg',
      specifier: 'link:D:/work/pkg',
      newVersion: 'link:../../../../work/pkg',
    }),
    undefined,
  )
})

test('rewriteLockEntry ignores another importer and quoted paths it cannot parse away', () => {
  const before = lockfile('linked-pkg', 'link:D:/work/pkg', 'link:../../../work/pkg')
  assert.equal(
    rewriteLockEntry(before, {
      importer: 'packages/app',
      name: 'linked-pkg',
      specifier: 'link:D:/work/pkg',
      newVersion: 'link:../../../../work/pkg',
    }),
    undefined,
  )
  // A path with a space stays a plain YAML scalar and keeps its spaces.
  const spaced = rewriteLockEntry(before, {
    importer: '.',
    name: 'linked-pkg',
    specifier: 'link:D:/work/pkg',
    newVersion: 'link:../../my work/pkg',
  })
  assert.match(spaced ?? '', /version: link:\.\.\/\.\.\/my work\/pkg/u)
  // A ` #` would start a comment, so that value has to be quoted.
  const hashed = rewriteLockEntry(before, {
    importer: '.',
    name: 'linked-pkg',
    specifier: 'link:D:/work/pkg',
    newVersion: 'link:../../my #pkg',
  })
  assert.match(hashed ?? '', /version: 'link:\.\.\/\.\.\/my #pkg'/u)
})

test('an absolute link spec and a stale relative lock version are repaired before pnpm runs', () => {
  const f = fixture()
  try {
    const spec = absoluteSpecFor('link', f.target)
    const stale = 'link:../../../Workspace/linked-pkg'
    writeProfile(f, { spec, lockSpecifier: spec, lockVersion: stale, linkTo: f.wrongTarget })

    const repaired = repairProfileLinks(f.profile, nowait)
    assert.equal(repaired.status, 'repaired')
    assert.equal(repaired.manifestChanged, false, 'the manifest spec was already absolute')
    assert.equal(repaired.lockfileChanged, true)
    assert.deepEqual(repaired.repaired, ['linked-pkg'])
    assert.deepEqual(repaired.linksRepaired, ['linked-pkg'])

    const lock = readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8')
    const expected = linkVersionFor('link', f.target, realpathSync(f.profile))
    assert.equal(lockSpecifier(lock, 'linked-pkg'), spec)
    assert.equal(lockVersion(lock, 'linked-pkg'), expected)
    assert.equal(resolve(f.realProfile, expected.slice('link:'.length)), f.target)

    const link = join(f.realProfile, 'node_modules', 'linked-pkg')
    assert.equal(realpathSync(link), realpathSync(f.target), 'the dangling link now reaches the package')
    assert.equal(existsSync(join(f.profile, 'package.json.upgrader-tmp')), false)
    assert.equal(existsSync(join(f.profile, 'pnpm-lock.yaml.upgrader-tmp')), false)

    const again = repairProfileLinks(f.profile, nowait)
    assert.equal(again.status, 'unchanged')
    assert.deepEqual(again.repaired, [])
    assert.equal(readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8'), lock, 'a second pass writes nothing')
  } finally {
    f.cleanup()
  }
})

test('a relative link spec that only resolves logically is made absolute, in both files', () => {
  const f = fixture()
  try {
    const relativeSpec = 'link:../../../Workspace/linked-pkg'
    writeProfile(f, {
      spec: relativeSpec,
      lockSpecifier: relativeSpec,
      lockVersion: relativeSpec,
      linkTo: f.target,
    })

    const repaired = repairProfileLinks(f.profile, nowait)
    assert.equal(repaired.status, 'repaired')
    assert.equal(repaired.manifestChanged, true)
    assert.equal(repaired.lockfileChanged, true)
    assert.deepEqual(repaired.linksRepaired, [], 'the link already reached the target')

    const manifest = JSON.parse(readFileSync(join(f.profile, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    const absolute = absoluteSpecFor('link', f.target)
    assert.equal(manifest.dependencies['linked-pkg'], absolute)
    const lock = readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8')
    assert.equal(lockSpecifier(lock, 'linked-pkg'), absolute)
    assert.equal(
      lockVersion(lock, 'linked-pkg'),
      linkVersionFor('link', f.target, realpathSync(f.profile)),
    )
    // The manifest keeps unrelated entries and its profile metadata.
    assert.equal(manifest.dependencies['other-pkg'], '1.2.3')
    assert.deepEqual((manifest as unknown as { dsh: unknown }).dsh, { profile: { bundles: ['linked-pkg'] } })

    assert.equal(repairProfileLinks(f.profile, nowait).status, 'unchanged')
  } finally {
    f.cleanup()
  }
})

test('a wrong node_modules link is repaired even when the manifest and lockfile agree', () => {
  const f = fixture()
  try {
    const spec = absoluteSpecFor('link', f.target)
    const good = linkVersionFor('link', f.target, realpathSync(f.profile))
    writeProfile(f, { spec, lockSpecifier: spec, lockVersion: good, linkTo: f.wrongTarget })

    const repaired = repairProfileLinks(f.profile, nowait)
    assert.equal(repaired.status, 'repaired')
    assert.equal(repaired.manifestChanged, false)
    assert.equal(repaired.lockfileChanged, false)
    assert.deepEqual(repaired.linksRepaired, ['linked-pkg'])
    assert.equal(
      realpathSync(join(f.realProfile, 'node_modules', 'linked-pkg')),
      realpathSync(f.target),
    )
  } finally {
    f.cleanup()
  }
})

test('a real directory under node_modules is not ours to replace', () => {
  const f = fixture()
  try {
    const spec = absoluteSpecFor('link', f.target)
    const good = linkVersionFor('link', f.target, realpathSync(f.profile))
    writeProfile(f, { spec, lockSpecifier: spec, lockVersion: good })
    const installed = join(f.realProfile, 'node_modules', 'linked-pkg')
    mkdirSync(installed, { recursive: true })
    writeFileSync(join(installed, 'marker.txt'), 'keep', 'utf8')

    const repaired = repairProfileLinks(f.profile, nowait)
    assert.equal(repaired.status, 'unchanged')
    assert.equal(readFileSync(join(installed, 'marker.txt'), 'utf8'), 'keep')
    assert.equal(isLink(installed), false)
  } finally {
    f.cleanup()
  }
})

test('a missing target and an alias-free profile are left alone', () => {
  const ordinary = profileDir()
  const f = fixture()
  try {
    const missing = 'link:../../../Workspace/missing-pkg'
    writeProfile(f, { spec: missing, lockSpecifier: missing, lockVersion: missing })
    const before = readFileSync(join(f.profile, 'package.json'), 'utf8')
    const lockBefore = readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8')
    const untouched = repairProfileLinks(f.profile, nowait)
    assert.equal(untouched.status, 'unchanged')
    assert.equal(readFileSync(join(f.profile, 'package.json'), 'utf8'), before)
    assert.equal(readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8'), lockBefore)

    const plainManifest = `${JSON.stringify({ name: 'p', private: true, dependencies: { broken: 'link:./missing' } }, undefined, 2)}\n`
    writeFileSync(
      join(ordinary, 'package.json'),
      plainManifest,
      'utf8',
    )
    assert.equal(repairProfileLinks(ordinary, nowait).status, 'unchanged')
    assert.equal(readFileSync(join(ordinary, 'package.json'), 'utf8'), plainManifest)
  } finally {
    f.cleanup()
    rmSync(ordinary, { recursive: true, force: true })
  }
})

test('a held writer lock leaves every file untouched and reports it', () => {
  const f = fixture()
  try {
    const spec = absoluteSpecFor('link', f.target)
    const stale = 'link:../../../Workspace/linked-pkg'
    writeProfile(f, { spec, lockSpecifier: spec, lockVersion: stale, linkTo: f.wrongTarget })
    const manifestBefore = readFileSync(join(f.profile, 'package.json'), 'utf8')
    const lockBefore = readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8')
    writeFileSync(join(f.profile, LOCK_FILE), `${process.pid}\n`, 'utf8')

    const skipped = repairProfileLinks(f.profile, nowait)
    assert.equal(skipped.status, 'skipped')
    assert.equal(skipped.reason, 'lock-busy')
    assert.equal(readFileSync(join(f.profile, 'package.json'), 'utf8'), manifestBefore)
    assert.equal(readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8'), lockBefore)
    const link = join(f.realProfile, 'node_modules', 'linked-pkg')
    assert.equal(resolve(dirname(link), readlinkSync(link)), f.wrongTarget, 'the broken link was not touched')
  } finally {
    rmSync(join(f.profile, LOCK_FILE), { force: true })
    f.cleanup()
  }
})

test('the log line names what changed, and the failure line names why the batch stopped', () => {
  const repaired = describeLinkRepair({
    status: 'repaired',
    repaired: ['linked-pkg'],
    manifestChanged: true,
    lockfileChanged: true,
    linksRepaired: ['linked-pkg'],
  })
  assert.equal(repaired, 'profile links: repaired linked-pkg (package.json, pnpm-lock.yaml, node_modules links)')
  assert.equal(
    describeLinkRepair({
      status: 'unchanged',
      repaired: [],
      manifestChanged: false,
      lockfileChanged: false,
      linksRepaired: [],
    }),
    'profile links: already resolve',
  )
  assert.equal(
    describeLinkRepair({
      status: 'failed',
      reason: 'link-failed',
      detail: 'node_modules/linked-pkg: EPERM',
      repaired: ['linked-pkg'],
      manifestChanged: false,
      lockfileChanged: true,
      linksRepaired: [],
    }),
    'profile links: could not repair linked-pkg — link-failed (node_modules/linked-pkg: EPERM)',
  )
  assert.equal(
    describeLinkRepair({
      status: 'skipped',
      reason: 'lock-busy',
      repaired: [],
      manifestChanged: false,
      lockfileChanged: false,
      linksRepaired: [],
    }),
    'profile links: left alone — lock-busy',
  )
})

test('toPosixPath is the identity away from Windows and converts separators on it', () => {
  assert.equal(toPosixPath('a/b'), 'a/b')
  if (process.platform === 'win32') assert.equal(toPosixPath('a\\b'), 'a/b')
  assert.equal(toPosixPath(relative('/a/b', '/a/c')), '../c')
})

test('a stale relative lock specifier is brought up to the manifest spec', () => {
  const f = fixture()
  try {
    const spec = absoluteSpecFor('link', f.target)
    const relativeSpec = 'link:../../../Workspace/linked-pkg'
    writeProfile(f, { spec, lockSpecifier: relativeSpec, lockVersion: relativeSpec, linkTo: f.target })

    const repaired = repairProfileLinks(f.profile, nowait)
    assert.equal(repaired.status, 'repaired')
    assert.equal(repaired.manifestChanged, false)
    assert.equal(repaired.lockfileChanged, true)
    const lock = readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8')
    assert.equal(lockSpecifier(lock, 'linked-pkg'), spec)
    assert.equal(
      lockVersion(lock, 'linked-pkg'),
      linkVersionFor('link', f.target, realpathSync(f.profile)),
    )
  } finally {
    f.cleanup()
  }
})

test('apply() repairs a stale profile link when the plugin loads', async () => {
  const f = fixture()
  try {
    const spec = absoluteSpecFor('link', f.target)
    const stale = 'link:../../../Workspace/linked-pkg'
    writeProfile(f, { spec, lockSpecifier: spec, lockVersion: stale, linkTo: f.wrongTarget })
    const { apply } = await import('../src/index.ts')
    const { setProfileDir } = await import('../src/host/manifest.ts')
    const ctx = {
      get(name: string) {
        return name === 'profileContext' ? { dir: f.profile } : undefined
      },
      effect(callback: () => () => void) {
        callback()
        return () => {}
      },
      on() {
        return () => {}
      },
      webServer: { register: () => () => {} },
    }
    try {
      apply(ctx as unknown as Parameters<typeof apply>[0])
      const lock = readFileSync(join(f.profile, 'pnpm-lock.yaml'), 'utf8')
      assert.equal(
        lockVersion(lock, 'linked-pkg'),
        linkVersionFor('link', f.target, realpathSync(f.profile)),
      )
      assert.equal(realpathSync(join(f.realProfile, 'node_modules', 'linked-pkg')), realpathSync(f.target))
    } finally {
      setProfileDir(undefined)
    }
  } finally {
    f.cleanup()
  }
})

test('a specifier rewrite survives a hand-edited lock entry with no version line', () => {
  const withoutVersion = [
    "lockfileVersion: '9.0'",
    '',
    'importers:',
    '',
    '  .:',
    '    dependencies:',
    '      linked-pkg:',
    '        specifier: link:D:/old/pkg',
    '',
    'packages:',
    '',
  ].join('\n')
  const edit = {
    importer: '.',
    name: 'linked-pkg',
    specifier: 'link:D:/old/pkg',
    newSpecifier: 'link:D:/new/pkg',
    newVersion: 'link:../pkg',
  }
  const after = rewriteLockEntry(withoutVersion, edit)
  assert.notEqual(after, undefined, 'the specifier change is not discarded')
  assert.equal(lockSpecifier(after ?? '', 'linked-pkg'), 'link:D:/new/pkg')
  assert.equal(after?.includes('version:'), false, 'no line is invented for the missing version')
  // With no specifier change there is nothing that can be written for this entry.
  assert.equal(
    rewriteLockEntry(withoutVersion, { ...edit, newSpecifier: 'link:D:/old/pkg' }),
    undefined,
  )
})
