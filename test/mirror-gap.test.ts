import test from 'node:test'
import assert from 'node:assert/strict'

import { versionsMissingFromMirror, UPSTREAM_REGISTRY } from '../src/host/registry.ts'
import type { PackumentEntry } from '../src/host/registry.ts'

/**
 * Serve a fixed version list per registry base.
 *
 * Both document shapes are answered: the packument, and the `dist-tags`
 * endpoint the gap check asks first. `latest` is the highest version in the
 * list, which is what a real registry publishes.
 *
 * @param documents - base URL -> versions published there.
 * @param seen - receives every URL fetched, in order.
 */
function stubRegistries(
  documents: Record<string, string[] | number>,
  seen: string[] = [],
): () => void {
  const original = globalThis.fetch
  const highest = (versions: string[]): string =>
    [...versions].sort((left, right) => {
      const [a, b] = left.split('.').map(Number)
      const [c, d] = right.split('.').map(Number)
      return (a - c) || (b - d)
    })[versions.length - 1] ?? ''
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input)
    seen.push(url)
    const base = url.startsWith(UPSTREAM_REGISTRY) ? UPSTREAM_REGISTRY : 'https://mirror.example'
    const answer = documents[base]
    if (answer === undefined) return new Response('nope', { status: 404 })
    if (typeof answer === 'number') return new Response('nope', { status: answer })
    // The single string the gap check reads before paying for a packument.
    if (url.includes('/-/package/')) {
      return new Response(JSON.stringify({ latest: highest(answer) }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(
      JSON.stringify({
        versions: Object.fromEntries(answer.map((v) => [v, {}])),
        'dist-tags': { latest: highest(answer) },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

test('versions the mirror lacks are reported, newest first', async () => {
  const restore = stubRegistries({
    'https://mirror.example': ['1.0.0', '1.1.0'],
    [UPSTREAM_REGISTRY]: ['1.0.0', '1.1.0', '1.2.0', '1.3.0'],
  })
  try {
    const missing = await versionsMissingFromMirror(
      'https://mirror.example',
      'pkg',
      '1.0.0',
      new Map<string, PackumentEntry>(),
      false,
    )
    assert.deepEqual(missing, ['1.3.0', '1.2.0'])
  } finally {
    restore()
  }
})

test('a mirror whose latest matches upstream is not asked for a packument', async () => {
  // This is the whole point of the dist-tags first step: when the mirror already
  // serves upstream's `latest`, there is no gap to enumerate, and the 17 MB of
  // upstream packuments stay unread. A mirror serves a version only after
  // copying it, so `latest` agreeing is proof enough for the one line the tab
  // offers.
  const seen: string[] = []
  const restore = stubRegistries(
    {
      'https://mirror.example': ['1.0.0', '1.1.0'],
      [UPSTREAM_REGISTRY]: ['1.0.0', '1.1.0'],
    },
    seen,
  )
  try {
    const missing = await versionsMissingFromMirror(
      'https://mirror.example',
      'pkg',
      '1.0.0',
      new Map<string, PackumentEntry>(),
      false,
    )
    assert.deepEqual(missing, [])
    const upstreamPackuments = seen.filter(
      (url) => url.startsWith(UPSTREAM_REGISTRY) && !url.includes('/-/package/'),
    )
    assert.deepEqual(upstreamPackuments, [], 'the upstream packument must not be read')
  } finally {
    restore()
  }
})

test('nothing is reported when the profile already uses the upstream registry', async () => {
  // Asking npm whether npm is missing something is a wasted round trip, and the
  // answer would be wrong the moment it returned anything.
  let called = false
  const original = globalThis.fetch
  globalThis.fetch = (async () => {
    called = true
    return new Response('{}', { status: 200 })
  }) as typeof fetch
  try {
    const missing = await versionsMissingFromMirror(
      `${UPSTREAM_REGISTRY}/`,
      'pkg',
      '1.0.0',
      new Map<string, PackumentEntry>(),
      false,
    )
    assert.deepEqual(missing, [])
    assert.equal(called, false, 'no request should be made')
  } finally {
    globalThis.fetch = original
  }
})

test('versions at or below what is installed are never reported', async () => {
  // An old release the mirror never carried is not something the tab offers, and
  // listing it would bury the one line that matters.
  const restore = stubRegistries({
    'https://mirror.example': ['1.0.0'],
    [UPSTREAM_REGISTRY]: ['0.9.0', '1.0.0', '1.1.0'],
  })
  try {
    const missing = await versionsMissingFromMirror(
      'https://mirror.example',
      'pkg',
      '1.1.0',
      new Map<string, PackumentEntry>(),
      false,
    )
    assert.deepEqual(missing, [])
  } finally {
    restore()
  }
})

test('an unreadable upstream is reported as no gap, not as every version missing', async () => {
  const restore = stubRegistries({
    'https://mirror.example': ['1.0.0'],
    [UPSTREAM_REGISTRY]: 500,
  })
  try {
    const missing = await versionsMissingFromMirror(
      'https://mirror.example',
      'pkg',
      '0.1.0',
      new Map<string, PackumentEntry>(),
      false,
    )
    assert.deepEqual(missing, [])
  } finally {
    restore()
  }
})

test('the upstream latest is cached and reused across two checks', async () => {
  // The page open, then the "check for updates" press: one round trip to
  // dist-tags, not two.
  const seen: string[] = []
  const cache = new Map<string, PackumentEntry>()
  const restore = stubRegistries(
    {
      'https://mirror.example': ['1.0.0'],
      [UPSTREAM_REGISTRY]: ['0.9.0', '1.0.0'],
    },
    seen,
  )
  try {
    await versionsMissingFromMirror('https://mirror.example', 'pkg', '1.0.0', cache, false)
    const first = seen.filter((url) => url.includes('/-/package/')).length
    await versionsMissingFromMirror('https://mirror.example', 'pkg', '1.0.0', cache, false)
    const second = seen.filter((url) => url.includes('/-/package/')).length
    assert.equal(first, 1)
    assert.equal(second, 1, 'the second check is served from the cache')
  } finally {
    restore()
  }
})

test('a mirror that is current reports nothing', async () => {
  const restore = stubRegistries({
    'https://mirror.example': ['1.0.0', '1.1.0'],
    [UPSTREAM_REGISTRY]: ['1.0.0', '1.1.0'],
  })
  try {
    const missing = await versionsMissingFromMirror(
      'https://mirror.example',
      'pkg',
      '1.0.0',
      new Map<string, PackumentEntry>(),
      false,
    )
    assert.deepEqual(missing, [])
  } finally {
    restore()
  }
})

test('a document the caller already holds is not read a second time', async () => {
  // A forced check ("Check for updates") reads every mirror document to build the
  // rows; asking for it again here doubled that transfer for every package on
  // exactly the path that was already the slow one.
  const seen: string[] = []
  const restore = stubRegistries(
    {
      'https://mirror.example': ['1.0.0'],
      [UPSTREAM_REGISTRY]: ['1.0.0', '1.1.0'],
    },
    seen,
  )
  try {
    const known = { versions: { '1.0.0': {} }, 'dist-tags': { latest: '1.0.0' } }
    const missing = await versionsMissingFromMirror(
      'https://mirror.example',
      'pkg',
      '1.0.0',
      new Map<string, PackumentEntry>(),
      true,
      known,
    )
    assert.deepEqual(missing, ['1.1.0'])
    const mirrorPackuments = seen.filter((url) => url.startsWith('https://mirror.example'))
    assert.deepEqual(mirrorPackuments, [], 'the mirror document the caller passed is used as-is')
  } finally {
    restore()
  }
})
