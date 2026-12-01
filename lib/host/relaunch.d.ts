/** What the helper needs to know to stop the app and start it again. */
export interface RestartTarget {
    /** The desktop shell's pid: this host's parent process. */
    appPid: number;
    /** The executable that starts that shell again. */
    appPath: string;
    /** How long to wait before stopping anything, so the HTTP answer lands. */
    delayMs: number;
}
/**
 * How long the helper waits before it stops the app.
 *
 * The click's response is a few hundred bytes over loopback; a second and a
 * half is long enough that it cannot lose that race on a loaded machine, and
 * short enough that the click still feels like it did something.
 */
export declare const RESTART_DELAY_MS = 1500;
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
export declare const RAISE_ARGUMENT = "--updated";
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
export declare function launchCommand(appPath: string): string;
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
export declare function relayCommand(execPath: string, helperPath: string): string;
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
export declare function helperScript(target: RestartTarget): string;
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
export declare function writeHelper(target: RestartTarget): string;
/**
 * Write the helper and start it detached.
 *
 * The helper is deliberately not waited for: it outlives this process by
 * design, so a handle on it would only keep an exit from looking clean.
 *
 * @param target - the app to stop and the executable to start.
 * @returns the path of the helper, for the route's answer and for the tests.
 */
export declare function startRelauncher(target: RestartTarget): string;
//# sourceMappingURL=relaunch.d.ts.map