/**
 * Restart the desktop app that this host runs inside.
 *
 * A plugin page cannot restart DSH: the desktop shell keeps `app.relaunch()` in
 * its own main process and its preload exposes no channel for it (`window.
 * dshDesktop` is the whole surface, and it has none). What the page *can* reach
 * is this host, and this host is a child of that main process — so the restart
 * it can honestly offer is "stop the app from outside, then start it again",
 * which is what a person would do by hand.
 *
 * The helper that does it has to outlive the app it is killing, so it is not
 * spawned as a child of this process: `taskkill /T` walks the child tree, and
 * Windows' `start /b` gives the helper a `cmd.exe` of its own before that
 * happens. Four details are load-bearing, each checked against the shipped app:
 *
 *  - the helper is started through `start /b`, or it dies with the tree it is
 *    supposed to outlive;
 *  - the helper runs on the same executable as this host, which *is* the
 *    Electron binary, so it only runs as a script while
 *    `ELECTRON_RUN_AS_NODE` is set — the host already has it, and it is
 *    inherited;
 *  - that variable must not reach the app, or `DeepSeek Harness.exe` comes back
 *    as a windowless node process. The helper clears it in the `cmd.exe` line
 *    that starts the app, so neither the helper's source nor this module ever
 *    reads the environment — the process environment is inherited and never
 *    inspected, which is why the capability declaration carries no
 *    `credentials` signal;
 *  - it waits before killing anything, so the answer to the click has already
 *    left the process that is about to die;
 *  - the app is started with `--updated`, the one argument that makes the shell
 *    raise its own window instead of showing it behind everything else.
 *
 * Windows only. Elsewhere the app is stopped by a signal whose handling is not
 * something this plugin can promise, so `buildHostInfo` reports
 * `canRestart: false` and the dialog keeps offering the manual instructions
 * instead of a button the host would refuse.
 *
 * @module dsh-plugin-upgrader/host/relaunch
 */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** What the helper needs to know to stop the app and start it again. */
export interface RestartTarget {
  /** The desktop shell's pid: this host's parent process. */
  appPid: number
  /** The executable that starts that shell again. */
  appPath: string
  /** How long to wait before stopping anything, so the HTTP answer lands. */
  delayMs: number
}

/**
 * How long the helper waits before it stops the app.
 *
 * The click's response is a few hundred bytes over loopback; a second and a
 * half is long enough that it cannot lose that race on a loaded machine, and
 * short enough that the click still feels like it did something.
 */
export const RESTART_DELAY_MS = 1500

/** How long the helper waits for the old app to let go before starting anew. */
const HANDOVER_MS = 1500

/** Where the helper is written; the same path every time. */
const HELPER_NAME = 'dsh-plugin-upgrader-restart.cjs'

/**
 * The argument that makes the shell bring its window to the front.
 *
 * The shell only raises the window on start when it is told the launch came
 * from an update (`raiseAfterUpdate`, set from `process.argv`); otherwise it
 * shows the window without taking focus, which lands the restarted app behind
 * whatever the user is looking at — visibly "only in the tray".
 *
 * @see {@link launchCommand} for why using it here is honest.
 */
export const RAISE_ARGUMENT = '--updated'

/**
 * The `cmd.exe` line that starts the app without Node mode.
 *
 * `set "ELECTRON_RUN_AS_NODE="` and `start` are one command line on purpose:
 * the variable is cleared in the very shell that starts the app, so the app
 * cannot inherit it. Doing it here rather than in the helper is what keeps the
 * environment out of the helper's source.
 *
 * `--updated` is passed because the only thing it does in the shell is raise
 * the window once, and a restart the user just clicked should come back to the
 * front rather than behind. It is not a lie to the updater: the flag is read in
 * one place, `raiseAfterUpdate`, which is consumed by `enterWorkspace` and
 * cleared before the welcome window path.
 *
 * Spawn this with `windowsVerbatimArguments: true`. Without it Node re-quotes
 * the line, `cmd.exe` fails to parse it, and because the relay's stdio is
 * ignored the failure is completely silent — a restart that simply never
 * happens, with no error anywhere.
 *
 * @param appPath - the executable to start.
 * @returns the command line for `cmd.exe /c`.
 */
export function launchCommand(appPath: string): string {
  return `set "ELECTRON_RUN_AS_NODE=" && start "" "${appPath}" ${RAISE_ARGUMENT}`
}

/**
 * The `cmd.exe` line that starts the helper, detached.
 *
 * `start /b` is the relay that makes the helper survive `taskkill /T`: the
 * helper's parent becomes this `cmd.exe`, which is not a descendant of the app.
 * Nothing is cleared here — the helper *needs* the variable to run as a script.
 *
 * @param execPath - the Electron executable, whose Node mode runs the helper.
 * @param helperPath - the script written by {@link writeHelper}.
 * @returns the command line for `cmd.exe /c`.
 */
export function relayCommand(execPath: string, helperPath: string): string {
  return `start "" /b "${execPath}" "${helperPath}"`
}

/**
 * The helper that does the swap.
 *
 * It is a Node script run by the same executable as the host (in Node mode),
 * which is what makes it survivable: `start /b` detaches it from the tree that
 * is about to be killed, and once detached its parent is a `cmd.exe` that
 * `taskkill /T` will never reach from here.
 *
 * Extracted, so the values that matter can be checked without a restart.
 *
 * @param target - the app to stop and the executable to start.
 * @returns the helper's source.
 */
export function helperScript(target: RestartTarget): string {
  return `// Restart DSH. Written by dsh-plugin-upgrader; safe to delete.
const { spawn, execFileSync } = require('node:child_process')

// Written out as values so the two waits are the ones the route decided on.
const START_DELAY = ${String(target.delayMs)}
const HANDOVER_DELAY = ${String(HANDOVER_MS)}

setTimeout(() => {
  try {
    execFileSync('taskkill', ['/PID', '${String(target.appPid)}', '/T', '/F'], { stdio: 'ignore' })
  } catch {}
  // Let the old process let go of its files and its port before the new one.
  setTimeout(() => {
    const child = spawn(
      'cmd.exe',
      ['/c', ${JSON.stringify(launchCommand(target.appPath))}],
      { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true },
    )
    child.unref()
  }, HANDOVER_DELAY)
}, START_DELAY)
`
}

/**
 * Write the helper to the temp dir.
 *
 * Separate from {@link startRelauncher} so the file it would run can be checked
 * without spawning anything: the spawn is a Windows-only command line, and a
 * test that ran it would be a test that only works on one platform.
 *
 * The path is fixed rather than unique — a second restart overwrites the first
 * helper, which is the right thing: the old one is about to lose its target.
 *
 * @param target - the app to stop and the executable to start.
 * @returns the helper's path.
 */
export function writeHelper(target: RestartTarget): string {
  const helperPath = join(tmpdir(), HELPER_NAME)
  writeFileSync(helperPath, helperScript(target), 'utf8')
  return helperPath
}

/**
 * Write the helper and start it detached.
 *
 * The helper is deliberately not waited for: it outlives this process by
 * design, so a handle on it would only keep an exit from looking clean.
 *
 * @param target - the app to stop and the executable to start.
 * @returns the path of the helper, for the route's answer and for the tests.
 */
export function startRelauncher(target: RestartTarget): string {
  const helperPath = writeHelper(target)
  const child = spawn('cmd.exe', ['/c', relayCommand(process.execPath, helperPath)], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: true,
  })
  child.unref()
  return helperPath
}
