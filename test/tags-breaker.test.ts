import test from 'node:test'
import assert from 'node:assert/strict'

import { cachedTags, TAGS_RETRY_MS, type TagEntry } from '../src/host/registry.ts'

/**
 * Answer every GitHub tag request with a fixed status.
 *
 * @param status - the HTTP status to answer with.
 * @param seen - receives every URL fetched.
 */
function stubGithub(status: number, seen: string[] = []): () => void {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request) => {
    seen.push(String(input))
    if (status === 200) {
      return new Response(JSON.stringify([{ name: 'v1.0.0' }]), { status: 200 })
    }
    return new Response('nope', { status })
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

test('a rate limit stops the rest of the page load from asking', async () => {
  // Measured here: api.github.com answered 403 to every unauthenticated request.
  // Ten installed packages meant ten pointless round trips of 0.19–2.08 s each
  // on the cold path — the tag column was empty AND the page was slow anyway.
  //
  // The counter is what makes this a real test: with the breaker gone, the
  // eleven lookups produce eleven requests and the assertion below fails.
  const seen: string[] = []
  const restore = stubGithub(403, seen)
  try {
    const cache = new Map<string, TagEntry>()
    for (let index = 0; index < 11; index += 1) {
      const tags = await cachedTags(`https://github.com/o/r${index}`, cache, false)
      assert.equal(tags, undefined, 'no tags are known, so rows fall back to /releases')
    }
    assert.equal(seen.length, 1, 'only the first repository is asked about')
  } finally {
    restore()
  }
})

test('a 404 is one repository\'s problem and silences nobody', async () => {
  // The breaker must fire on rate limiting only. A deleted repository would
  // otherwise take every other package's links down with it.
  const seen: string[] = []
  const restore = stubGithub(404, seen)
  try {
    const cache = new Map<string, TagEntry>()
    await cachedTags('https://github.com/o/a', cache, false)
    await cachedTags('https://github.com/o/b', cache, false)
    assert.equal(seen.length, 2, 'the second repository is still asked about')
  } finally {
    restore()
  }
})

test('forcing a check does not spend the same refused requests again', async () => {
  // A rate limit is an hourly quota, not a transient fault. "Check for updates"
  // clears per-repository failures, which can be transient; it must NOT clear
  // this one, or the button costs ten round trips and changes nothing.
  const seen: string[] = []
  const restore = stubGithub(403, seen)
  try {
    const cache = new Map<string, TagEntry>()
    await cachedTags('https://github.com/o/a', cache, false)
    await cachedTags('https://github.com/o/b', cache, false)
    assert.equal(seen.length, 1)
    await cachedTags('https://github.com/o/b', cache, true)
    assert.equal(seen.length, 1, 'the breaker survives a forced read')
  } finally {
    restore()
  }
})

test('a forced read still clears a single repository\'s failure', async () => {
  // The other half of the same rule: a 404 or a bad URL is per-repository, and
  // the person pressing the button deserves a fresh attempt at those.
  const seen: string[] = []
  const restore = stubGithub(404, seen)
  try {
    const cache = new Map<string, TagEntry>()
    await cachedTags('https://github.com/o/a', cache, false)
    assert.equal(seen.length, 1)
    await cachedTags('https://github.com/o/a', cache, true)
    assert.equal(seen.length, 2, 'a per-repository failure is retried on demand')
  } finally {
    restore()
  }
})

test('a tag list that worked is still served from the cache', async () => {
  const seen: string[] = []
  const restore = stubGithub(200, seen)
  try {
    const cache = new Map<string, TagEntry>()
    const first = await cachedTags('https://github.com/o/a', cache, false)
    const second = await cachedTags('https://github.com/o/a', cache, false)
    assert.deepEqual([...(first ?? [])], ['v1.0.0'])
    assert.deepEqual([...(second ?? [])], ['v1.0.0'])
    assert.equal(seen.length, 1)
  } finally {
    restore()
  }
})

test('lookups started at the same moment spend one request, not four', async () => {
  // The four rows of a page load start together. Without a reservation they all
  // pass an empty breaker check before any of them has an answer, and all four
  // get refused: measured 8 requests instead of 1 on the first load, and 4
  // instead of 1 on every load after it.
  const seen: string[] = []
  const restore = stubGithub(403, seen)
  try {
    const cache = new Map<string, TagEntry>()
    await Promise.all(
      ['a', 'b', 'c', 'd'].map((repo) => cachedTags(`https://github.com/o/${repo}`, cache, false)),
    )
    assert.equal(seen.length, 1, 'only one probe is on the wire')
  } finally {
    restore()
  }
})

test('a probe that succeeds removes the reservation instead of poisoning it', async () => {
  // If the placeholder outlived a successful request, every later page load would
  // be silent for the whole failure window even though GitHub was answering.
  const seen: string[] = []
  const restore = stubGithub(200, seen)
  try {
    const cache = new Map<string, TagEntry>()
    await cachedTags('https://github.com/o/a', cache, false)
    assert.equal(cache.has('github:rate-limited'), false, 'nothing is left behind')
    const tags = await cachedTags('https://github.com/o/b', cache, false)
    assert.deepEqual([...(tags ?? [])], ['v1.0.0'], 'the next repository is asked normally')
    assert.equal(seen.length, 2)
  } finally {
    restore()
  }
})

test('the breaker expires on the same timer as an ordinary failure', () => {
  // Not a deadline anyone should tune: it is the failure TTL, and it exists so a
  // blocked client tries again rather than staying silent for the whole session.
  assert.ok(TAGS_RETRY_MS > 0 && TAGS_RETRY_MS <= 5 * 60 * 1000)
})

test('a breaker older than the retry window lets the next lookup through', async () => {
  // The sentinel: the record is planted already expired, so the code must ignore
  // it. If the age check were dropped, the count would stay at zero.
  const seen: string[] = []
  const restore = stubGithub(200, seen)
  try {
    const cache = new Map<string, TagEntry>()
    cache.set('github:rate-limited', { error: 'github 403 (rate limited)', at: Date.now() - TAGS_RETRY_MS - 1 })
    const tags = await cachedTags('https://github.com/o/a', cache, false)
    assert.deepEqual([...(tags ?? [])], ['v1.0.0'])
    assert.equal(seen.length, 1)
  } finally {
    restore()
  }
})
