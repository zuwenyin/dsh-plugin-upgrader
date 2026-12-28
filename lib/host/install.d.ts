import type { ChangeResult, PluginManager, StepRecord } from './manager.ts';
/** Progress sink for one job. */
export type LogSink = (message: string) => void;
/**
 * Called with the id of the installation currently in flight.
 *
 * `runStep` mints the id it hands the manager, and cancellation needs exactly
 * that id: the manager answers `not-running` for anything else. Reporting it
 * here lets the job record stay cancellable across the whole step, including
 * the removal a version replacement starts with.
 */
export type RequestIdSink = (requestId: string) => void;
/** One step's outcome, including every failure stage. */
export interface StepOutcome {
    name: string;
    version: string;
    spec: string;
    requestId: string;
    ok: boolean;
    enabled?: boolean;
    application?: ChangeResult['application'];
    changed?: boolean;
    stage?: 'install' | 'remove' | 'enable';
    restartReason?: string;
    message?: string;
    detail?: string;
    pendingBuilds?: string[];
    warnings?: string[];
    /** The version this step put back after destroying the one that was there. */
    rolledBack?: string;
    /**
     * The version that is on disk again but that the host could not activate.
     *
     * Separate from `rolledBack` on purpose. Both mean "the old files are back";
     * only `rolledBack` means the plugin runs again. A user told the wrong one
     * either thinks a missing plugin is fine, or goes off to install a package
     * that is already installed.
     */
    inactive?: string;
    /** Why a repair did not fully work: the host's diagnostic, when it had one. */
    rollbackReason?: string;
    packageResult?: {
        exitCode: number;
        kind?: string;
        timedOut?: boolean;
        tail?: string;
    };
}
/**
 * Allowed per-step actions.
 *
 * `remove`, `enable` and `disable` are dispatched to `removeStep` / `toggleStep`
 * by the job runner rather than to `runStep`; they are in this set because the
 * request validator is the only place that decides whether a step is worth
 * starting at all.
 */
export declare const ACTIONS: Set<string>;
/**
 * One version's DSH requirement, looked up only when a step is about to run.
 *
 * The lookup is injected rather than imported so this module keeps no registry
 * client: the caller already has the packument cache and the chosen registry,
 * and asking the network here would duplicate both.
 */
export interface InstallGuard {
    /** The DSH build this process runs, when it could be read. */
    runtimeVersion?: string | undefined;
    /** The requirement `name@version` declares, or `undefined` when unknown. */
    requirementOf: (name: string, version: string) => Promise<{
        range: string;
    } | undefined>;
}
/**
 * Re-apply the enabled state a step asked for after the package was replaced.
 *
 * `installBundle` activates what it installs, so a disabled plugin would
 * otherwise come back enabled; the bundle switch is the persistent lever.
 *
 * @param manager - the plugin manager.
 * @param step - the step that just ran.
 * @param wanted - the state to restore, if any.
 * @param log - progress sink.
 * @returns the state now in effect, if known.
 */
export declare function restoreEnabledState(manager: PluginManager, step: Pick<StepRecord, 'name'>, wanted: boolean | undefined, log: LogSink): Promise<boolean | undefined>;
/**
 * Put a bundle back in the profile's selection after a failed replacement.
 *
 * `removeBundle` has to deselect the bundle to get the loader to drop its rows,
 * and a step that removes but then fails to install leaves it deselected: the
 * package stays in `dependencies`, the code stays on disk, and nothing loads it
 * — the plugin simply disappears from the page with no way back except the same
 * toggle by hand. This is the recovery for that window.
 *
 * Best effort by design: the step has already failed for the reported reason,
 * and turning a recovery failure into a louder second error would bury it.
 *
 * @param manager - the plugin manager.
 * @param name - the bundle to re-select.
 * @param log - progress sink.
 * @returns whether the bundle was re-selected.
 */
export declare function restoreSelection(manager: PluginManager, name: string, log: LogSink): Promise<boolean>;
/**
 * Run one step: install the exact version, falling back to remove + install,
 * then restore the plugin's previous enabled state.
 *
 * Every outcome — including a thrown manager call — comes back as one record so
 * the job log can report per-plugin success without a second error channel.
 *
 * @param manager - the plugin manager.
 * @param step - the requested change.
 * @param log - progress sink.
 * @param announce - receives the request id the step installs under.
 * @param registry - the registry chosen in this plugin's config, if any.
 * @param guard - the compatibility check, when the caller can supply one.
 * @returns the outcome record.
 */
export declare function runStep(manager: PluginManager, step: StepRecord, log: LogSink, announce?: RequestIdSink, registry?: string, guard?: InstallGuard): Promise<StepOutcome>;
/**
 * Remove one bundle, for good.
 *
 * Deliberately not `runStep`: that function's job is to end with a version
 * installed, and every failure path in it (`recover`, `rollBack`,
 * `restoreSelection`, `restoreEnabledState`) exists to put back what a failed
 * replacement destroyed. Running a removal through it would mean a refused
 * removal quietly reinstalls the package the user just asked to be gone, and a
 * successful one is reported through a code path that then tries to set the
 * enabled flag of a package that no longer exists.
 *
 * So this is a second, smaller entry point with one rule: it either removes the
 * bundle or it says why not. Nothing here ever installs anything.
 *
 * @param manager - the plugin manager.
 * @param step - the removal step.
 * @param log - progress sink.
 * @returns the outcome, in the same shape the panel already reads.
 */
export declare function removeStep(manager: PluginManager, step: Pick<StepRecord, 'name'>, log: LogSink): Promise<StepOutcome>;
/**
 * Enable or disable one bundle through the manager, never installing or removing.
 *
 * Separate from `runStep` for the same reason `removeStep` is: `runStep`'s promise
 * is that a version ends up on disk, and its repair path would fight a disable.
 * Here the only thing asked of the host is `setBundleEnabled`, and every refusal
 * is reported with the manager's own code and diagnostic.
 *
 * @param manager - the plugin manager.
 * @param step - the bundle to switch.
 * @param enabled - `true` to enable it, `false` to disable it.
 * @param log - progress sink.
 * @returns the outcome, in the same shape the panel already reads.
 */
export declare function toggleStep(manager: PluginManager, step: Pick<StepRecord, 'name'>, enabled: boolean, log: LogSink): Promise<StepOutcome>;
/**
 * Whether a step names something this plugin is willing to install.
 *
 * A `remove`, `enable` or `disable` step names a bundle and nothing else — there
 * is no version to install, and demanding one would make those actions
 * unreachable through the request validator.
 *
 * @param step - one element of the request body.
 * @returns an error code, or undefined when valid.
 */
export declare function validateStep(step: unknown): string | undefined;
//# sourceMappingURL=install.d.ts.map