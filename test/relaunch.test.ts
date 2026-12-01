import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { RESTART_DELAY_MS, RAISE_ARGUMENT, helperScript, launchCommand, relayCommand, writeHelper } from '../src/host/relaunch.ts'

/**
 * The script the helper would run, for one app.
 *
 * @param appPid - the process to stop.
 * @param appPath - the executable to start again.
 * @returns the helper's source.
 */
const scriptFor = (appPid: number, appPath: string): string =>
  helperScript({ appPid, appPath, delayMs: RESTART_DELAY_MS })

test('the helper kills the app only after the page has been answered', () => {
  const script = scriptFor(4242, 'C:\\Apps\\DSH\\DeepSeek Harness.exe')
  /**
   * A kill that raced the HTTP answer would leave the user with a lost click and
   * a dead app, so the kill is asserted to sit inside a timer armed with the
   * delay — not merely to appear somewhere in the file.
   */
  assert.match(script, new RegExp(`const START_DELAY = ${String(RESTART_DELAY_MS)}`))
  assert.match(script, /setTimeout\(\(\) => \{[\s\S]*execFileSync\('taskkill'[\s\S]*\}, START_DELAY\)/)
})

test('the app is started only after the old one had time to let go', () => {
  const script = scriptFor(1, 'C:\\DeepSeek Harness.exe')
  // Starting the new app while the old one still holds its port and its files is
  // how a restart turns into a second dead window.
  const kill = script.indexOf("execFileSync('taskkill'")
  const spawn = script.indexOf('spawn(')
  assert.ok(kill >= 0 && spawn > kill, 'the kill comes first')
  assert.match(script.slice(kill), /setTimeout\(\(\) => \{[\s\S]*spawn\(/)
})

test('the helper reads no environment of its own', () => {
  // `process.env` here would be a `credentials` capability signal for the store
  // scanner, and there is no need for one: the variable that must not reach the
  // app is cleared in the cmd.exe line that starts it.
  assert.ok(!scriptFor(1, 'C:\\DeepSeek Harness.exe').includes('process.env'))
})

test('the app is started through a shell that clears Node mode first', () => {
  const line = launchCommand('C:\\Apps\\DeepSeek Harness.exe')
  // The helper runs *on* this Electron binary in Node mode, so the variable is
  // in its environment; inherited by the app it means a windowless process.
  const cleared = line.indexOf('set "ELECTRON_RUN_AS_NODE="')
  const started = line.indexOf('start ""')
  assert.ok(cleared >= 0, 'the variable is cleared')
  assert.ok(cleared < started, 'cleared before the app is started')
  assert.ok(line.includes('"C:\\Apps\\DeepSeek Harness.exe"'), 'the exact path is passed through')
})

test('the app is asked to come back to the front', () => {
  // Without this the shell shows the window without taking focus, so a restart
  // the user just clicked lands behind whatever they are looking at and looks
  // like the app never came back.
  const line = launchCommand('C:\\Apps\\DeepSeek Harness.exe')
  const started = line.indexOf('start ""')
  assert.equal(line.slice(started).trim().endsWith(RAISE_ARGUMENT), true, 'the raise flag follows the app path')
})

test('the app is launched through exactly that command line', () => {
  // A plain `spawn(appPath)` would inherit Node mode and come back headless.
  const appPath = 'C:\\Program Files\\Deep Seek\\DeepSeek Harness.exe'
  assert.ok(scriptFor(7, appPath).includes(JSON.stringify(launchCommand(appPath))))
})

test('the relay keeps Node mode and uses start /b', () => {
  // The helper needs the variable to run as a script at all, and `start /b` is
  // what re-parents it out of the tree that is about to be killed.
  const line = relayCommand('C:\\node.exe', 'C:\\Temp\\helper.cjs')
  assert.ok(!line.includes('ELECTRON_RUN_AS_NODE'), 'the helper keeps Node mode')
  assert.match(line, /start "" \/b/)
  assert.ok(line.includes('"C:\\node.exe" "C:\\Temp\\helper.cjs"'), 'the exact paths are passed through')
})

test('the app is started detached from the helper', () => {
  const script = scriptFor(9, 'C:\\a.exe')
  assert.match(script, /detached: true/)
  assert.match(script, /child\.unref\(\)/)
})

test('the helper is written where a stale one cannot be half-read', () => {
  // The same path every time, so a restart that was interrupted cannot leave the
  // next one running yesterday's target. What is on disk is the script above,
  // byte for byte — the values in it are the ones the route just computed.
  const target = {
    appPid: 2 ** 22 + 12345,
    appPath: 'C:\\definitely-not-an-app.exe',
    delayMs: 60_000,
  }
  const helperPath = writeHelper(target)
  assert.match(helperPath, /dsh-plugin-upgrader-restart\.cjs$/)
  assert.ok(helperPath.includes('Temp') || helperPath.includes('tmp'), 'the helper lives in the temp dir')
  assert.equal(readFileSync(helperPath, 'utf8'), helperScript(target))
  assert.equal(writeHelper(target), helperPath, 'a second restart reuses the same path')
})
