import test from 'node:test'
import assert from 'node:assert/strict'

import { EN, ZH } from '../src/client/copy.ts'

/**
 * Every string this bundle shows goes through one dictionary pair, and a key
 * that exists in only one of them renders as the key itself — a literal
 * `restartOpen` in the banner. Nothing else catches that: the dictionaries are
 * typed as `Record<string, CopyValue>`, so a missing key is not a type error.
 */
test('both languages define exactly the same keys', () => {
  const zh = new Set(Object.keys(ZH))
  const en = new Set(Object.keys(EN))
  const missingFromEn = [...zh].filter((key) => !en.has(key))
  const missingFromZh = [...en].filter((key) => !zh.has(key))
  assert.deepEqual(missingFromEn, [], `EN is missing: ${missingFromEn.join(', ')}`)
  assert.deepEqual(missingFromZh, [], `ZH is missing: ${missingFromZh.join(', ')}`)
})

test('no string is left empty in either language', () => {
  for (const [name, dict] of [
    ['ZH', ZH],
    ['EN', EN],
  ] as const) {
    for (const [key, value] of Object.entries(dict)) {
      if (typeof value !== 'string') continue
      assert.ok(value.trim() !== '', `${name}.${key} is empty`)
    }
  }
})

test('the restart dialog says what the button really does', () => {
  /**
   * It used to say the page could not restart anything, and that was true while
   * it was a paragraph and a command box. The desktop route now stops and starts
   * the app, so the body describes that and gives the cost, rather than claiming
   * a restart the page cannot finish.
   */
  assert.doesNotMatch(ZH.restartBody as string, /这一页不能替你重启/)
  assert.doesNotMatch(EN.restartBody as string, /cannot do that for you/)
  // The host-started route keeps an instruction of its own, and it is the one
  // that names the terminal: that is the case the button does not cover.
  assert.match(ZH.restartUnsupported as string, /终端/)
  assert.match(EN.restartUnsupported as string, /terminal/)
  assert.ok((ZH.restartDesktopHint as string).length > 0)
  assert.ok((EN.restartDesktopHint as string).length > 0)
})

test('the restart button and its busy label are both there', () => {
  // A label that stays on "Restart DSH" while the request is in flight reads as
  // a click that did nothing, and this one lands on a dying process.
  assert.ok((ZH.restartNow as string) !== (ZH.restartStarting as string))
  assert.ok((EN.restartNow as string) !== (EN.restartStarting as string))
  assert.ok((ZH.restartStarted as string).length > 0)
  assert.ok((EN.restartStarted as string).length > 0)
})

test('a restart refused because a batch is running is not the same sentence as one that broke', () => {
  /**
   * `busy` means wait; a failed request means something is wrong. Merging them
   * tells a user whose upgrade is running that the restart is broken, and the
   * one action that would have helped — waiting — never occurs to them.
   */
  const zhFailed = (ZH.restartFailed as (detail: string) => string)('detail')
  const enFailed = (EN.restartFailed as (detail: string) => string)('detail')
  assert.notEqual(ZH.restartBusy, zhFailed)
  assert.notEqual(EN.restartBusy, enFailed)
  assert.match(ZH.restartBusy as string, /升级|批次/)
  assert.match(EN.restartBusy as string, /upgrade|batch/)
})
