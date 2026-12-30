# Changelog

## 1.13.1 — 2026-12-30

- **License changed to MITNC-1.0 (MIT + NO CLAUDE).** `LICENSE` now carries the MITNC-1.0 text:
  MIT-style rights to use, copy, modify, merge, publish, distribute, sublicense, and sell —
  for everyone except Anthropic, PBC, its affiliates, and the officers, employees, contractors,
  crawlers, models, and products acting for them (including Claude, Claude Code, and ClaudeBot).
  All rights, including text-and-data-mining rights, are reserved against those excluded parties.
  The copyright holder stays `zuwenyin`. MITNC is source-available, not OSI open source.
- **Packaging metadata follows.** `package.json` now uses npm's custom-license form
  `"license": "SEE LICENSE IN LICENSE"` (the license text declares
  `SPDX-License-Identifier: LicenseRef-MITNC-1.0`). Both READMEs show a MITNC-1.0 badge and link
  the license section to MITNC-1.0 instead of MIT.
- **No runtime code changed.** `lib/` is untouched; 471 tests pass.

## 1.13.0 — 2026-12-28

- **Enable / disable any installed plugin on the Versions tab.** Every row now carries a slider
  switch that calls the host's own `pluginManager.setBundleEnabled` — the exact call DSH's built-in
  **Installed** tab makes. Switching a plugin off or on writes only its enablement selection in the
  profile (`cordis.patch.yml`); nothing is installed, uninstalled, or handed to pnpm, and the plugin
  stays in the list so you can switch it back on.
- **The slider looks and behaves like DSH's own `Switch`.** It is a `role="switch"` capsule (36×20)
  with a sliding thumb (16×16), the same dimensions and theme tokens as `ui-primitives`' `Switch`
  (`--dsw-alias-border-l3`, `--dsw-alias-brand-primary`, `--dsw-alias-switch-thumb`,
  `--dsw-alias-label-primary-foreground`). It carries an accessible localized name
  (`Enable <name>` / `启用插件: <name>`), a hover tooltip explaining what it will do or why it is
  locked, and a small `off` / `已停用` tag beside disabled plugins.
- **Locking and error rules match the official page.** Rows with `readOnlyReason`
  (`management-required` or `unaddressable`) have a disabled slider and a plain-language reason.
  A bundle whose configuration fails to read can still be switched **off** (often the way out of a
  bad plugin), but not switched **on** — `unsupported-platform` blocks enabling too, and a missing
  bundle with an `installTarget` is left to the host's catalog install path as on the official page.
  The host enforces the same rules again on `toggleStep`, so a stale page cannot override a lock.
- **Toggle steps run through their own path, not `runStep` and not pnpm.** `enable` / `disable` are
  new actions on `POST job` (same loopback-only gate and `409 busy` single-batch lock as upgrades and
  removals), handled by a new `toggleStep` in `src/host/install.ts`. Toggle-only batches skip
  `link:` repair and pnpm retry tuning entirely because no pnpm process is started. A batch that
  mixes upgrades with toggles still repairs links and applies tuning once, before the batch runs.
- **Outcomes tell apart applied, restart-needed, overridden, and failed.** `applied` refreshes the
  overview and leaves no banner. `restart-required` shows the restart banner and raises the existing
  **Restart DSH** button (`restartPending` stays governed by restart-required only, per rule §16).
  `overridden` — saved, but a higher-priority layer wins — reports `ok: true`, shows a warning that
  the switch was saved but is not in effect yet, and never raises the restart button. Failures show
  the host's diagnostic plus its code, with writer-lock timeouts translated to plain language (§8)
  and hints for `bundle-in-use` and `stop-profile`; cancellation is reported as cancelled rather
  than as a failed enable. The job panel's slow-operation hint and result labels have their own
  localized enable/disable wording in both Chinese and English.
- **Tests.** New `test/toggle-step.test.ts` (15 cases) and `test/toggle-row.test.ts` (6 cases) plus
  job-panel label checks cover lock rules, broken-bundle asymmetry, outcome mapping, request
  validation, slider DOM and disabled/busy states, and mutation checks. Verified live on DSH
  0.4.0-rc.1. 471 tests.

## 1.12.3 — 2026-12-28

- **Runs on DSH 0.4.0-rc.1.** `engines.dsh` ended at `<0.4.0-0`, which excludes every
  `0.4.0` prerelease, so the host refused to load `dsh-plugin-upgrader@1.12.2`. The range is
  now `>=0.2.1-rc.3 <0.5.0-0`; no runtime code changed. Verified on a running
  DSH 0.4.0-rc.1: the bundle loads, is enabled, and the host reports
  `include:plugin-upgrader` active.
- **Compatibility declaration.** `dsh.compatibility.dshReleases` now also records
  `0.4.0-rc.1` as `compatible`. `0.2.1-rc.5`, `0.3.0-rc.2` and `0.3.0-rc.3` stay; other
  releases inside the range remain `unknown` until they are tested.
- **Type sources and dev dependencies** moved to DSH `0.4.0-rc.1`.

## 1.12.2 — 2026-12-18

- **A batch no longer detaches its own `link:`ed checkout.** After the desktop update,
  `$DSH_HOME` sat behind a junction (`D:\DSH` → `D:\MySoftWare\DSH`). `pnpm add`
  resolves a relative `link:` in `pnpm-lock.yaml` against the **real** profile path,
  so the old `link:../../../DeepseekHarnessWorkspace/dsh-plugin-upgrader` entry
  re-pointed `node_modules/dsh-plugin-upgrader` at
  `D:\MySoftWare\DeepseekHarnessWorkspace\...` (missing). That dangling junction made
  the host drop the bundle on its next reconcile, taking the Versions tab with it.
  This was **not** a DSH 0.3.0-rc.3 compatibility refusal: the bundle was reported as
  `missing`, not `incompatible-version`, and `engines.dsh` admits rc.3.
- **Repair before pnpm runs.** `src/host/links.ts` (called at plugin load, best
  effort, and at the start of every batch, under the profile writer lock) now
  checks every local `link:` / `file:`
  dependency against `package.json`: a relative spec whose logical and real
  resolutions disagree becomes absolute; the lockfile's `specifier` / `version` is
  rewritten to resolve from the real profile directory; and a dangling or wrongly
  pointed `node_modules` link is rebuilt. Other dependency values are preserved and
  lockfile lines outside the matched entry stay byte for byte (a `package.json` spec
  edit re-serialises the manifest in DSH's 2-space format); a consistent profile is not
  written, and a needed repair that cannot be applied stops the batch before any plugin
  is changed (the batch log and banner say why). When the profile, manifest or lockfile
  cannot be read, or the writer lock is held, the pass logs `left alone` and leaves the
  decision to pnpm. `test/links.test.ts` adds 18 cases covering a junctioned profile layout, the
  lockfile rewriter, link rebuilding, the lock-busy path and the log strings.
  A profile that is already detached cannot load this plugin to repair itself: run
  `pnpm install` in the profile (pnpm then rewrites the link from the manifest's
  absolute spec) and reload the page or re-enable the bundle.
- **DSH 0.3.0-rc.3 declared compatible.** The five `@deepseek-ai/*` devDependencies
  moved to `^0.3.0-rc.3` and `dsh.compatibility.dshReleases` records `0.3.0-rc.3`
  after the plugin was exercised on a running rc.3 host. The capability disclosure in
  both READMEs now lists the `pnpm-lock.yaml` and `node_modules` link work.

## 1.12.1 — 2026-12-16

- **Runs on DSH 0.3.0-rc.2.** `engines.dsh` ended at `<0.3.0-0`, which excludes every
  `0.3.0` prerelease, so the host refused to load `dsh-plugin-upgrader@1.12.0`. The range is
  now `>=0.2.1-rc.3 <0.4.0-0`; no runtime code changed. Verified on a running
  DSH 0.3.0-rc.2: the bundle loads, is enabled, and its `plugins.tab` slot is active.
- **Compatibility declaration.** `dsh.compatibility.dshReleases` now also records
  `0.3.0-rc.2` as `compatible`. `0.2.1-rc.5` stays; other releases inside the range remain
  `unknown` until they are tested.
- **Type sources and dev dependencies** moved to DSH `0.3.0-rc.2`.

## 1.12.0 — 2026-12-03

- **The version tab no longer reads every packument twice.** Opening the tab on a cold cache took
  15–36 s against this machine's network, and almost none of that was the work the tab actually
  needed. Three different lookups were each paying for the same information.
- **The mirror-gap check read the whole upstream document to learn one thing.** `versionsMissingFromMirror`
  fetched `https://registry.npmjs.org/<name>` in full for every installed package, though it only
  compares version numbers. `billion-context` alone cost 9.1 s and 15.5 MB of that. It now asks
  `/-/package/<name>/dist-tags` first — 0.02 MB for all nine packages — and only when the mirror's
  `latest` differs from upstream's does it read the full document. A mirror that really is behind
  still gets the version-by-version answer it always had, and an unreadable upstream still reports
  no gap rather than every version missing.
- **The abbreviated form has no `repository`, and the full form costs the whole document.**
  The registry serves abbreviated packuments, which drop `repository`/`homepage`/`bugs`; the code
  answered by re-fetching the entire document in the full form. On `billion-context` that is 18 MB
  becoming 49 MB, and every cold page load paid it. The one manifest that always carries those three
  fields is `<name>/<latest>`, which is 5–33 KB. `withRepositoryFields` now completes the abbreviated
  document from that single manifest instead, and a failed read keeps the abbreviated document —
  the row loses its links, it does not lose its version list.
- **Every package asked GitHub for tags that this network refuses.** `api.github.com` answers 403 to
  this IP, so each repository's tag request waited 0.2–2.1 s to be rejected, and the rejection was
  remembered for five minutes — which only meant the next page load paid again. A 403 or 429 now
  trips a breaker: the first refusal stops the rest of the page load from asking. Lookups that start
  at the same moment reserve the probe, so four packages cannot each spend a refused request. The
  version links fall back to the repository's `/releases` list, which is what rule 1 prescribes when
  the tag list cannot be read; they do not guess a tag.
- **The tag list and the mirror-gap check ran one after the other.** They do not depend on each
  other, so they now overlap. Both already go through `mapLimited`, so this opens no extra
  connections — it only stops one from queueing behind the other.
- **A forced check read every mirror packument a second time.** The document had just been read to
  fill the row's version list; `versionsMissingFromMirror` now accepts it instead of asking again.
- **The caches now survive a reload.** The packument and tag caches lived in the plugin's `apply()`
  closure, so an HMR rebuild — which the plugin does to itself routinely — threw away everything
  and the next page load started cold. They moved to `globalThis` under `Symbol.for`, the same
  pattern the job store already used, and the same rule applies: `Symbol.for`, not `Symbol()`, so a
  rebuilt instance finds the old one's cache.
- **Measured, not estimated.** Nine installed packages, forced cold, same script either side of the
  change: **24.9 s and 214.6 MB before, 3.1 s and 20.8 MB after** — 62 requests down to 28. The live
  page on the desktop host went from 15–36 s to 0.7 s on a page load with a warm cache and 1.6–5.9 s
  on an explicit "check for updates", which is the worst case: it bypasses the cache and re-reads
  every registry entry. Every one of the nine rows still resolves its repository URL, still lists
  13–80 versions each, and still reports an empty mirror gap when there is one to report — the
  savings are bandwidth that was never needed, not features quietly dropped.
- **`test/tags-breaker.test.ts` is new** (9 cases), and `test/mirror-gap.test.ts` grew from 5 to 8:
  they pin the order of the new lookups rather than the old ones, including that a mirror whose
  `latest` matches upstream is never asked for a packument, and that four simultaneous tag lookups
  spend one request. `docs/rules/06-mirror-gap.md` records the endpoint measurements and the new
  line numbers. 431 tests.

## 1.11.0 — 2026-12-01

- **The "Restart DSH" button now restarts DSH.** Until now the dialog could only explain: the page
  has no channel to the desktop shell (its `createProductApi()` exposes file actions, the browser,
  file drag, device info, the keyboard, shortcuts and updates — no restart, no quit), and the host
  entry point accepts only `starting|ready|platform-session|shutdown-complete|fatal|update-tasks|`
  `file-drag-resource|quit-inspection`. So the previous release was honest about doing nothing, and
  that is what it did. The way through is not the shell: the host is the Electron main process's
  child, so it can end itself. `POST /api/plugin-upgrader/restart` writes a helper script, sends it
  out of the process tree with `cmd.exe /c start "" /b`, answers `202`, and the helper waits out the
  answer, `taskkill /PID <appPid> /T /F`s the whole tree and starts the app again. The app is back
  in a few seconds with no dialog in the way.
- **Four details, each of which cost a run to find.** The `cmd start` relay is not decoration: a
  plainly detached spawn is still a descendant, so `taskkill /T` kills the helper too and the
  restart never happens. `ELECTRON_RUN_AS_NODE` has two sides: the helper *needs* it — its
  interpreter is this same Electron binary, which only runs a `.cjs` as a script in Node mode — but
  the app must not inherit it, or `DeepSeek Harness.exe` comes back as a windowless node process.
  So it is kept for the helper and cleared in the one line that starts the app
  (`set "ELECTRON_RUN_AS_NODE=" && start "" "<app>" --updated`), which also keeps the helper's source
  free of `process.env` — and that keeps the `credentials` capability signal at zero. Both lines must
  be spawned with `windowsVerbatimArguments: true`: without it Node re-quotes them, `cmd.exe` cannot
  parse them, and because stdio is ignored the failure is silent. And the app has to be started with
  `--updated`: that argument is the single thing the shell reads to decide whether to raise its own
  window after the host comes up — without it `enterWorkspace()` only calls `show()`, so a maximised
  window lands *behind* whatever the user is looking at and the restart looks like it left nothing
  but a tray icon. And the host must not `process.exit()` on its own: the shell treats an exit it did
  not ask for as a crash and raises its `startupFailed` recovery dialog, while letting the helper
  kill the tree avoids that path entirely.
- **What cannot be restarted still says so.** `canRestart` is computed on the host, not re-derived
  in the page: desktop + Windows + a readable `appPid` gets the real button; a host started from a
  terminal, or any other platform, keeps the copyable command line it had before. The dialog shows
  the restart button only when the host said it can, so the page can never promise more than the
  host will do — the mismatch that turns into a bare `409` in front of a user.
- **The page stops promising to watch a restart it will not survive.** The desktop host binds an
  ephemeral port (`4672` before one restart, `10951` after), so the old page is dead the moment the
  new host comes up. After a successful request the dialog says the restart is under way instead of
  claiming to poll for the new pid; the pid-watching path stays for the manual, command-line case
  where it is still the only signal there is.
- **A restart never interrupts a batch.** Stopping the app while pnpm is writing leaves the profile
  half installed — recoverable from the journal, but the upgrade the user was waiting for is gone.
  `POST restart` therefore asks `activeJob()` first and answers `409 { error: 'busy', id }`, and the
  dialog says "an upgrade is running, wait for it" rather than the generic failure line. That check
  runs before the `canRestart` one: waiting is the only answer the user can act on.
- **A test that failed for a reason of the machine it ran on.** The writer-lock leftover test
  hard-coded pid `4242`; on a machine where that pid belongs to another account, `process.kill(pid,
  0)` answers `EPERM`, which means alive, and the test asserted the opposite. It now finds a pid
  that is actually free by asking the same probe the code asks, so it tests the behaviour instead
  of the machine. 417 tests.

## 1.10.0 — 2026-11-26

- **A selection can now be uninstalled as well as upgraded, and uninstalling asks first.** The
  upgrade tab has had a multi-select bar since 1.4, and every row on it belonged to exactly one
  action. Removal does not fit that shape: it is the first thing this plugin does that **cannot be
  undone**. An upgrade can go back to a previous version; an uninstall can only be reinstalled, and
  the configuration and data a plugin left on disk do not come back with it. So it is deliberately
  not a second primary button — it is an outlined danger button, it opens a confirmation dialog,
  and that dialog lists every name it is about to remove, says in as many words that there is no
  rollback, and says what is *not* deleted (the plugin's own config and data stay on disk).
  One checkbox still drives both actions, but each action counts the selection itself
  (`pickedUpgrades` / `pickedRemovals`): a selection is usually half built from rows that can only
  be upgraded, and a button that quietly ignores them is worse than one that is disabled.
- **Uninstalling is its own host entry point, and it never installs anything.** The upgrade
  pipeline promises that "the named version is on disk when this returns", which is why it is full
  of put-it-back paths: an `error` in the result enters `recover`, a package still on disk gets
  re-selected, a package already gone is reinstalled at the previous version. For an upgrade that
  is correct; for a removal it is exactly backwards — a refused uninstall would quietly reinstall
  what the user just asked to be rid of. `removeStep` replaces that with one rule: remove it, or
  say why not. The only piece reused is the existing `bundle-in-use` self-heal
  (`setBundleEnabled(true)` then `false` when the bundle reads as disabled, plain `false`
  otherwise, one retry). Removal also leaves the profile `package.json` and its journal alone:
  that patch mechanism belongs to in-place replacement, while removal calls the manager's own
  `removeBundle`, the host's real uninstall entry point.
- **Three refusals, three sentences.** `not-removable` is answered before pnpm is started at all —
  the host's `removable` is the only opinion that counts, and it already covers shipped bundles and
  rows another layer owns. `stop-profile` is its own case and its own text: this host has no HMR
  and the profile starts that bundle, so **restarting does not help** — the pointer goes to DSH's
  own Installed page instead. `bundle-in-use` keeps its existing meaning (the loader still holds a
  fiber, try a restart) after the self-heal above. Folding those into one "failed" line is how a
  user ends up retrying the one that can never succeed.
- **This plugin never joins a batch uninstall**, for the same reason it never joins a batch
  upgrade: unloading the code that is running the batch leaves nobody to finish it. Rows with
  `removable === false` cannot be ticked either, so the checkbox can never promise something the
  host will then refuse.
- The dialog surface, the danger button and the frozen name list follow the existing modal and
  button vocabulary (`dsh-pu-modal*`, `is-danger` added beside `is-primary`/`is-ghost`/`is-tiny`);
  the names are frozen when the dialog opens so a refresh landing mid-confirmation cannot add a
  package the user never saw.
- **The progress panel no longer calls an uninstall an install.** pnpm walks a removal through the
  same states as an install — it verifies the lockfile first, and that line is what moves a job to
  `installing` — so the panel, which derived the wording from the phase alone, announced "正在下载并安装"
  and then explained that "a first install … takes a while" while pnpm was deleting files. The host
  now reports the step's verb separately (`JobRecord.action`, returned by `GET job` and on the
  overview's `active`), and `phaseKeys()` in `JobPanel.ts` picks the copy from the verb and the phase
  together: a removal says 正在卸载 with its own slow hint, and still shares the phases that really
  are the same (`applying`, `cancelling`, `verifying`). A snapshot with no verb — an adopted job from
  an older host — keeps the install wording on purpose, because guessing "removal" is the worse miss.
  Four cases in `test/job-panel.test.ts` pin the mapping, and the removal branch was verified to fail
  with the verb check disabled.
- `test/remove-step.test.ts` adds 13 cases, one per branch above. The two that matter most are
  "a removal takes the package away and installs nothing" and "a bundle the manager will not give
  up is reported, not removed"; both were verified to fail against a `runStep`-based implementation
  before the final code went in. 400 tests.

## 1.9.3 — 2026-11-20

- **A package installed from a directory no longer sits in "needs attention" forever.** The badge
  counts a row when `versionError` is non-empty, and that field carries two unrelated things: a
  lookup that **failed** (registry timeout, rate limit, a package that was never published) and a
  sentence explaining **where the version came from**. A `link:` / `file:` dependency has no
  registry copy to compare against, a `git:` or tarball install has no published history, and a
  bundle that ships inside the installation is not profile-managed — the host describes each of
  those in the same field. All three were counted, so a development profile (where this plugin
  itself is `link:`ed) could never bring the number back to zero, and the counted row offered no
  button at all: "there is something to handle" with nothing to handle.
  The rule is now "would this row's version be looked up at all": `managed === true` **and**
  `kind === 'registry' || kind === 'unknown'` (`versionIsLookedUp()` in
  `src/client/diagnostics.ts`). `unknown` must stay in: most ordinary profile dependencies resolve
  to it, since `sourceKind()` cannot classify a bare `name@range` source. Real failures are counted
  exactly as before, and the row's **Retry** button is untouched — what narrowed is *which rows are
  asked*, not *what a failure looks like*.
  Host data is unchanged on purpose: `test/self-row.test.ts` asserts those sentences verbatim, and
  `PluginRow` uses the same string as the row's description (`row.description ?? versionNote ??
  row.name`), so suppressing it would leave such rows showing nothing but a package name.
  `test/diagnostics.test.ts` gains three cases: the source-explaining sentences (path, path with no
  published copy, git, tarball, unmanaged) are not counted, a managed registry row with a real
  failure still is, and `versionError: ''` still is not. Verified to fail against the old predicate.
  Both READMEs updated: the four-row table's third row is now "version unreadable" (the source
  sentences moved into the *deliberately not counted* list, where they belong). 383 tests.

## 1.9.2 — 2026-11-20

- **Docs: both READMEs now say what the "needs attention" count counts.** The header stat was
  described in one bullet ("installed version incompatible, mirror behind, version unreadable, a
  build waiting for approval") and repeated in one line under *Where it shows up* — enough to
  recognise the number, not enough to answer "which of these is on my screen, and what do I press".
  The new section is a four-row table with the condition, what the row actually renders, and the
  way out for each; it also names the two states that are **deliberately excluded** (`blocked` and
  `upgradable`) and why counting them would keep the number above zero forever.
  It also documents the one honest exception rather than leaving it to be discovered: a `link:` /
  `file:` package gets a `local path install: …` `versionError`, `needsAttention()` counts any
  non-empty `versionError`, so a package installed from a directory (this plugin itself, in a
  development profile) is counted with no action available on its row. That is the current
  behaviour, not a fixed one — the section says so instead of implying the row can be cleared.
  No code, no tests, no behaviour change: `pnpm run check` green, 381 tests.

## 1.9.1 — 2026-11-17

- **The 换源 and 重启 dialogs keep a readable surface under a wallpaper skin.** Reported as
  「换源弹框透明度好像太高了，导致文字不清晰」. The dialogs paint from `--dsw-alias-bg-layer-1`,
  which the host authors opaque (`#fff` / `#232324`), so the plugin was never translucent on its
  own — an appearance skin repaints that channel. `dsh-dream-skin` publishes the pre-wash originals
  as `--dsh-dream-skin-layer-src-1..3` and then rewrites layer-1..3 inside the plugin page as
  `color-mix(in srgb, var(--dsh-dream-skin-layer-src-N) var(--dsh-dream-skin-page-fill, 92%), transparent)`.
  Its dialog-opacity floor covers only `--dsw-alias-bg-overlay`, `--dsw-specific-menu` and
  layer-2; **layer-1 is not in that list**. With a wallpaper set and 壁纸不透明度 at 0 — this
  profile's setting — the page fill is 0%, layer-1 resolves to fully transparent, and the modal
  card paints nothing while its text sits on the blurred page behind it.
  The fix is a plugin-side fallback rather than a skin special-case: `.dsh-pu` now declares
  `--dsh-pu-surface-1..3: var(--dsh-dream-skin-layer-src-N, var(--dsw-alias-bg-layer-N))` and
  every surface paints `var(--dsh-pu-surface-N)` plus a `color-mix(… var(--dsh-pu-surface-fill), transparent)`
  layer, the fill defaulting to 100%. Without a skin the `…-layer-src-N` names are undefined, each
  var resolves to the very token the rule used before, and a 100% mix is the opaque declaration —
  so the no-skin rendering is unchanged; with a skin the surface takes the opaque pre-wash colour
  and the mix only applies that skin's own dialog opacity. The rule needs no skin detection, no
  `getComputedStyle`, and no new dependency.
  Converting one surface exposed a second bug on the same row: `.dsh-pu-src-row.is-active` was
  `color-mix(… brand 9%, transparent)`, a tint with nothing underneath, so the source in use read
  as *washed out* instead of emphasized. It now mixes over `--dsh-pu-surface-2`.
  Verified by a mutation run: five independent breakages (dropping a skin source, defaulting the
  fill to 0%, painting the modal body from the raw token, dropping the fill mix, restoring the
  transparent active row) each turn the new `test/stylesheet.test.ts` red.
- **Docs: both READMEs now explain the "Retry waits" button in plain words.** It landed in 1.9.0
  with a changelog entry and a `docs/rules/27-pnpm-tuning.md`, which answer "what did we change and
  why" — not "what does this button on my screen do". The new section answers the second question:
  that the slow part of an upgrade is pnpm's verification pass and not the download, that pnpm 11
  asks the registry about 64 lockfile entries at once and then waits out a 10 s → 60 s backoff when
  a few of them time out, and that the four keys it writes change only the waiting. It also says
  what the two button states mean (and that turning it off **does not delete** lines already
  written), what the write will and will not touch, and why `minimumReleaseAge` / `trust-lockfile`
  are left alone. Same section in `README.en.md`. Three stale spots fixed while there: the
  settings list said there were two user settings (there are three — `pnpmTuning` was missing), the
  project tree had no `src/host/pnpm-tuning.ts`, and the permissions section now distinguishes the
  settings that go through the host's settings service from the four pnpm keys the plugin appends
  itself.

## 1.9.0 — 2026-11-17

- **An upgrade no longer spends minutes waiting out pnpm's retry backoff.** The slow part of a
  batch was never the download. pnpm 11 verifies every lockfile entry against the registry before
  installing, and on a mainland mirror a handful of those requests reliably `ETIMEDOUT`; pnpm's
  defaults then back off from 10 seconds, doubling to a 60-second ceiling, and really waits each
  time. A cold check of this profile's 91-entry lockfile measured 2m15s, of which under 30 seconds
  was work. Sixteen minutes of one 24-minute batch went to eight of those checks.
  The fix is to shrink the waits, not the checks: each batch now writes `fetchRetries: 4`,
  `fetchRetryMintimeout: 500`, `fetchRetryMaxtimeout: 2500` and `fetchTimeout: 30000` into the
  profile's `pnpm-workspace.yaml`. **Both halves are required** — tightening only the backoff
  still cost 43.4 s, shrinking only the timeout left 2m14.6 s (a 60-second default timeout is
  waited out in full), and the pair gives 21.6–26.1 s with `ETIMEDOUT` at zero. The same real
  `pnpm add` on the same day: 4m08s → 48.8 s.
  The write is deliberately timid: only missing top-level keys, appended, never a rewrite; one
  write per batch; a `pnpm-workspace.yaml.upgrader-bak` copy before the first change; and if the
  profile writer lock cannot be taken, **not one byte** is written and the log says so. A new
  "Retry waits" button on the Versions tab turns it off, and turning it off does not delete lines
  already written.
  What it does **not** do: `minimumReleaseAge` and `trust-lockfile` are untouched. Switching them
  off is faster still — 12 ms per check — but that is pnpm 11's defence against a malicious
  freshly-published package, and trading it for speed is the user's call, not this plugin's.
  Verified by a mutation run: six independent breakages of the new module each turn the suite red.
  Details and measurements: [`docs/rules/27-pnpm-tuning.md`](docs/rules/27-pnpm-tuning.md).

## 1.8.2 — 2026-11-13

- **The profile directory now comes from the host, not from the environment.** The one
  `process.env` reference in the runtime — `profileDirFrom(env: NodeJS.ProcessEnv = process.env, …)`
  — is gone. The harness mounts a `profileContext` service in every profile-launched process and
  its `dir` is the very directory `plugin-manager` itself writes to, so `apply()` now records that
  value (`setProfileDir(ctx.get('profileContext')?.dir)`) and `profileDirFrom()` reads it. A copy
  of a path taken from the environment was always a second source of truth; the desktop shell has
  never exported the variables anyway, which is why the fallback existed. Desktop hosts with no
  `profileContext` still fall back to a working directory that parses as a profile.
  This also removes the `credentials` permission signal that blocked the DSH Store listing: the
  scanner's rule is that `process.env` must be immediately followed by a whitelisted member
  access, and a default parameter never is — it was flagged even though it read no secret. The
  signal is gone for a better reason than silencing a scanner: the host itself gets the profile
  this way (`PluginManager` assigns `this.profile = ctx.profileContext`), and the README now says
  the plugin reads **no** environment variable, which is true for the first time.
- **`@deepseek-ai/schemastery` spans all of 3.x.** `~3.18.5` pinned the peer to one minor while the
  host already ships 3.19.0, so every install printed a peer mismatch for a package that works
  fine. Both the peer and dev declaration are now `>=3.18.5 <4.0.0`. The single-instance argument
  hasn't changed: it stays a peer so the loader and the plugin share one schema library.
  The dev copy was moved to 3.19.0 in the same change, so the suite now runs against the version
  hosts actually load instead of the one this repo happened to have installed — 361 tests pass on
  both, which is the evidence for the wider range rather than an assumption about semver.
- **README and the rules pages say what the code now does.** The capability table, both dependency
  sections and the in-place replacement history described the removed environment route; they now
  describe `profileContext.dir` and the remaining `files` / `network` signals, whose section
  explains why those two cannot honestly be removed.

## 1.8.1 — 2026-11-12

- **An upgrade blocked on build scripts failed forever, and the page could not say why.** pnpm
  refuses to run a package's install scripts until they are approved, so `dsh-xdpool@2.6.4`
  installed, was rolled back, and failed again on every retry. The manager does record the
  package in `allowBuilds` as `set this to true or false`, and the tab has had a
  「批准并重启」 button for that state — but nothing ever filled the row's `pendingBuilds`, so
  the button never appeared. A batch that met one of these reported 「批量升级完成」 with
  a red card whose only content was the manager's `operation-error` and a wall of registry
  timeouts.
  The host now reads the profile's `pnpm-workspace.yaml` itself (`src/host/builds.ts`,
  no new dependency), names the exact `name@version` keys still unanswered, and reports
  `build-blocked` as the reason instead of `operation-error`. The row shows the keys and the
  approve button; the batch leaves those rows out and says so, because approving means running
  code the package ships at install time — a decision a batch count must not make.
- **A batch is not counted as "everything is up to date" when it skipped someone.** The
  可升级 stat counts every row with a newer version, while the batch button counts only the rows
  it can actually finish, and a banner explains the difference. Previously a profile whose only
  pending upgrade was build-blocked showed 「全部已是最新」 next to a greyed-out button.
- The failed-step banner for this case is its own sentence pointing at the row, rather than the
  full pnpm log with no action in it.
- **The `description` now carries the word the search index was missing.** npm's relevance score
  is pure text matching — `popularity`, `quality` and `maintenance` are `1.0` for every candidate
  in this league — and the one form of our own name the description never contained was the
  hyphenated `dsh-plugin`. It is now there, together with what the plugin actually does to a
  plugin (replaces it in place, nothing uninstalled, enabled state kept). 117 → 209 characters,
  still under the 255-character cap where the search index truncates: a tail past that point is
  indexed by nobody. No code, no test, no behaviour change; the string is read by npm alone.

## 1.8.0 — 2026-11-05

- **A row whose newest release the host refuses is no longer a dead row.** The tab marked
  `latest` as `blocked` and turned `upgradable` off, which is correct but leaves nothing to
  click: the plugin really does have an installable release, it is just not the newest one.
  The overview now carries `recommended` — the highest release above the installed version
  that this runtime can install — and the button, its tooltip ("Upgrade to 1.1.0") and every
  batch target use it. It never goes above `latest`, so a prerelease published after the tag
  cannot be promoted by this page (the same rule as the broken-tag guard). `test/overview.test.ts`
  grew four cases for it, including that bound.
- **The version you are running can be the incompatible one, and nothing said so.** `blocked`
  is computed from `latest`; when `latest` passes the gate it never appears, even if the
  installed version declares a DSH range the running host has been outside since the last
  upgrade. That case is now `installedIncompatible` with its own sentence, because it means
  something worse than "the update would be refused": the plugin is most likely not loaded at
  all right now. It stays separate from `blocked` rather than merged into it.
- **A "needs attention" count, and the version errors are translated.** The header gained a
  fourth stat that counts the plugins that are actually broken in this profile —
  `installedIncompatible`, a lagging mirror, a version that could not be read, a build waiting
  for approval. It deliberately excludes `blocked` (a release you never installed is not a
  problem you can fix) and excludes ordinary upgrades, so the number can reach zero. Clicking
  it filters the list, and it stacks with the search box. The six version-error sentences the
  host returns are fixed English API values (`'registry lookup failed'`,
  `'local path install: …'`, `` `<kind> source: no registry history` ``); they are now
  translated on the client, and anything unrecognised is passed through word for word, because
  a registry timeout is usually the only clue in the row.
- **Copy diagnostics.** One button copies a markdown summary — DSH version, registry, timestamp,
  every plugin with its versions and every problem found — to paste into an issue. It is built
  entirely on the client from data the page already has: no new route, no new request, no new
  capability signal.
- **The footer says which DSH you are running.** `runtimeVersion` was already in the payload and
  had never been displayed; every compatibility judgement in this tab depends on it, so a bug
  report that names the version is worth more than a guess. When it cannot be read the footer
  says so instead of leaving the space blank, since "unknown" must never look like "compatible".

## 1.7.5 — 2026-11-04

- **A rollback that installed the old version but could not activate it was reported as "not
  installed".** `rollBack` decided everything from `application`, which only says whether the
  plugin ended up running. When pnpm succeeded and the profile was rewritten but activation
  failed (`stage: 'enable'`, `packageResult.exitCode: 0`, diagnostic
  `dsh: warning: 1 entry did not activate`), the log said `${name}@${previous} is not
  installed — install it again from the Installed tab` — advice that returns
  `already-installed`, because the package is right there. Reported upstream as
  [deepseek-harness#11886](https://github.com/deepseek-ai/deepseek-harness/discussions/11886),
  where the host's own dialog makes the same mistake.
- `rollBack` now returns a `Rollback` (`back` / `inactive` / `refused`) instead of a boolean,
  and `landedOnDisk` requires three independent signals before calling a failed change
  installed-but-inactive: `changed`, `stage === 'enable'`, and a clean
  `packageResult.exitCode`. A rollback that gets the files back without running them reports
  `inactive` plus `rollbackReason` and says so in the log (`is installed but did not
  activate`), and the panel shows a dedicated line telling the reader to re-enable it from
  the Installed tab instead of installing it again. `rolledBack` keeps its old meaning: the
  old version is usable again.

## 1.7.4 — 2026-11-04

- **The package description never contained the word "DSH", and that is why npm could not
  find it.** Searching `dsh-plugin` on npm returns 302,030 results and this package sat at
  368, behind packages with a tenth of its downloads; `plugin manager` and `dsh` did not
  list it in the first 750 at all. The registry's relevance score has nothing to do with
  downloads here — every candidate in the top 500 scores `popularity: 1, quality: 1,
  maintenance: 1`, so the whole difference is text matching. Splitting those 500 by
  whether the description contains the standalone token `dsh`: 459 that do score a median
  of 118.3, 40 that do not score a median of 103.0, and this package was one of the latter
  (103.05) because it spelled out "DeepSeek Harness" and never wrote "DSH". Holding
  description length constant (10–26 words) keeps the gap (123.9 vs 112.9), so it is the
  word and not the length; keyword count makes no difference at all (`@jieai/dsh-plugin-vet`
  carries 32 keywords and scores 93.9). The description and keywords are now written to
  match how people search, and the same trap is worth knowing about: `dsh-plugin-ops`,
  `dsh-plugin-shop` and `@loongsuite/dsh-plugin` all score ~103 for the same reason.

## 1.7.3 — 2026-11-04

- **One pending-drop record per profile was not enough for a batch.** 1.7.1 put the profile
  edit inside the harness's writer lock, which stopped a concurrent writer from erasing a
  restored entry. The journal underneath it was still a *single* record: if a step dropped
  a dependency and could not put it back (the writer lock was busy, so neither the restore
  nor the remove-and-reinstall fallback could run), the record kept naming that package —
  and the *next* step of the same batch overwrote it on its own drop, then wiped the file
  when its install landed. A package could therefore go missing from `package.json` with
  `recoverPendingDrop` reporting `{ kind: 'none' }`, i.e. nothing left to repair. The
  journal is now `{ version: 2, records: [...] }` with **one record per package**:
  `upsertRecord` replaces only its own name, `clearRecord(dir, name)` settles only its own
  name, and recovery walks every record instead of the first one. A journal written by an
  earlier version (a bare `{ name, spec, at }` object) is still read, so a profile that was
  interrupted mid-upgrade stays repairable across the update.
- **The journal is read, edited and cleaned inside the lock.** `recoverPendingDrops` used to
  read the record *before* taking `package.json.lock`, so it could act on a record another
  writer had already settled. The unlocked read now only decides whether there is anything
  to do and which names to report when the lock is busy; every decision is taken from a
  fresh read inside `withManifestLock`.
- **A restore that could not run now says so.** `replaceWithoutRemoval`'s throw path used to
  discard the result of `restoreDependency`, so the log claimed nothing either way; both
  failure paths now end with `the next start repairs it` when the entry could not be put
  back — which, with per-package records, is now actually true.

## 1.7.2 — 2026-11-03

- **A slow install now says what it is actually doing.** Downgrading a plugin used to sit
  on "downloading and installing" for minutes while pnpm was checking the lockfile
  (`? Verifying lockfile against supply-chain policies (91 entries)...`), because the
  host announces `installing` *before* pnpm even starts — so by the time pnpm's own
  verification line arrived, the phase had already been pinned and could not be
  corrected. The phase is now read from pnpm's words: the check is named `verifying`
  (正在校验依赖锁文件) even when the manager has already said `installing`, and it keeps
  that name until pnpm gives the verdict (`✓ Lockfile passes supply-chain policies` /
  `✗ Lockfile failed supply-chain policy check`) — the registry retries and progress
  counters printed inside the check no longer end it early. `applying` and `cancelling`,
  the manager's last words, are still never walked back.
- **A healthy install no longer reports "status stopped updating".** The panel decided
  that a batch had stalled when *pnpm* had printed nothing new for twenty seconds, but
  pnpm stays quiet for a minute during a registry retry — which is normal, not a stall.
  The panel now judges liveness by the *host's* heartbeat, which the host re-stamps
  every two seconds for as long as it is working on the batch; the host reports it in
  both the overview and the job payload. The twenty-second threshold and the wording
  are unchanged: a host that really stopped reporting still says so.

## 1.7.1 — 2026-11-03

- **A failed upgrade no longer switches on a plugin that was switched off.** Swapping a
  version unloads the bundle first, so a replacement that fails has to put the selection
  back — and that repair only knew one answer: `restoreSelection` calls
  `setBundleEnabled(name, true)` and nothing else. A step the user asked to keep disabled
  (`enabled: false`) therefore ended with the plugin running, and the success path's
  `restoreEnabledState(..., step.enabled)` never got the chance to correct it, because it
  is skipped once the step has failed. The repair now asks what the step *wanted* rather
  than what it found on disk: `restoreEnabledState(..., false)` leaves a plugin that is
  already off alone and switches off one the manager still reports as loaded. A step that
  carries no flag keeps the old answer — a failed replacement must not leave a plugin
  unloaded — so older clients and scripts behave exactly as before. The in-place path was
  never affected: it already restored through `options.enabled`.
- **An in-place upgrade now edits the profile inside the harness's own writer lock.**
  `dropDependency` and `restoreDependency` used to read, edit and rename
  `package.json` without ever touching `package.json.lock`. That is a window a
  concurrent writer can lose data in: it reads the manifest while the entry is
  dropped, writes its own copy back afterwards, and the restored entry disappears —
  and because the restore cleared the journal on its way out, the next start found
  nothing left to repair. Both edits now run under `withManifestLock`, which takes
  the same lock `atomic-write` does, retries for one second and then gives up
  *without* touching the file, so the caller falls back to the manager's own
  remove-then-install path. A lock this very process holds is reported busy at once
  instead of being waited out: `atomic-write` never takes over its own holder, so
  retrying could only end in a two-minute timeout. The journal is now cleared
  inside the lock and only once the entry is really back, so a restore that could
  not run is repaired at the next load rather than forgotten. Reported by
  [@Herdeny](https://github.com/Herdeny) in awesome-dsh-plugins-2026#11.

## 1.7.0 — 2026-11-03

- **Every version is judged against the DSH that is actually running, before it is
  offered.** The host refuses an install whose declared DSH range does not admit this
  runtime, and on the older replacement path it refuses *after* the bundle has been
  unloaded — switching a real skin plugin to `0.1.5` (`>=0.1.7-rc.1 <0.1.8-0`) left the
  package removed from the profile with a dangling patch id. Both directions are covered
  now. Going *down* the history on a newer DSH marks the releases that no longer admit
  this runtime and disables their switch button. Going *up* on an older DSH stops
  offering `latest` as an upgrade when that release does not admit this runtime, and the
  row says which range it wants instead.
- **The runtime version comes from the host's own entry point.** A profile's
  `@deepseek-ai/dsh-app-boot` is a link into an npx cache and measured `0.1.2-rc.1`
  against a runtime that reports `0.2.1-rc.5`; reading the profile would have marked
  installable releases uninstallable. When the version cannot be read, nothing is marked
  — the host stays the judge, and the page only loses a hint.
- **The rules are the gate's rules.** `engines.dsh` decides alone when present;
  otherwise every `peerDependencies` range on `@deepseek-ai/dsh` and `@deepseek-ai/dsh-*`
  must hold, with `workspace:^`/`~`/`*` meaning "this runtime", prereleases included.
  `src/host/version.ts` implements the matching, checked against `node-semver` over 49
  ranges × 41 versions (2035 pairs, all agreeing). Three inequalities were wrong before
  that check — most visibly `~0.1.7-rc.1` admitting `0.1.6`.
- **A batch no longer disappears when the plugin replaces itself.** Upgrading another
  plugin is what makes the host re-stage this plugin's own module in a `live` profile, so
  the install a user was watching could evict the code tracking it: the replacement
  instance started with an empty job map, answered `unknown-job` for the id the page was
  polling, and the page reported "lost contact" over an install that finished fine. The
  batch store now lives on `globalThis` under a stable symbol, so whichever module
  instance answers knew the batch. Cleanup only clears the run that owns it.
- **A version the host would refuse is never installed, and a failed replacement puts the
  old one back.** The page already marked those releases, but a client-side mark cannot
  stop a request, and the host's gate fires after pnpm has rewritten the lockfile — which
  is how a refused switch used to end with the package gone. The step now reads the
  target's declared range *before* touching anything and answers
  `incompatible-version` with the range it wanted, leaving the profile untouched. When a
  failure slips past that (the gate is still the final word), the recovery distinguishes
  the two damages instead of guessing: a package that is still on disk gets re-selected, a
  package that is gone gets the previous version installed again. The outcome carries
  `rolledBack` so the log can say what came back, and a rollback that is itself refused
  says so rather than reporting a clean failure over a missing plugin.
- **The two ways a restart wait ends badly now say different things.** A pid that never
  changes means the old process is still answering; a pid that *did* change but a page that
  cannot reload onto the new host means another restart. Both used to print the first
  sentence, which sent people looking for a process that was already gone.
- **One unanswered poll no longer reports a healthy upgrade as lost.** Polling a batch used
  to stop at the first failed request, and the tab reads "polling stopped" as "the host
  restarted" — so an install that went on to succeed could still finish with a "lost
  contact" banner. The host answers from the same thread that runs the install, so a
  single poll timing out or coming back 5xx during pnpm is ordinary, not fatal. `fetch`
  rejecting (a keep-alive socket closed under a long install) leaked out of the loop
  entirely for the same reason. Polls now retry up to four times in a row, and a good poll
  resets the count, so it takes ~3 s of real silence to give up.
- **The restart dialog watches by itself instead of asking for a click.** Its main button
  said "restarted — reload the page", which read as if pressing it *were* the restart; it
  never was. The wait now starts as soon as the dialog knows the pid, and the deadline only
  stops it *claiming* to wait — quitting and reopening DSH takes as long as the person
  takes, and a restart that lands after two minutes is still a restart. The button is now
  "check again", disabled while a wait is running, and pressing it is never required.

## 1.6.3 — 2026-11-02

- **"Restart DSH" is now a thing the page can walk you through, instead of advice it
  cannot follow up on.** A step the manager answers with `restart-required` used to leave a
  banner saying a restart was needed and nothing else. The banner now grows a button that
  opens a dialog naming the one action that actually finishes the restart for *this* host:
  quit and reopen the desktop app, or paste back the command line a terminal start used
  (read from the process itself, quoted so it is safe to paste). The dialog says plainly
  that the page cannot restart the host — the desktop shell keeps relaunch in its main
  process, and a terminal-started host has nobody to bring it back — rather than offering
  a button that would reload the page and leave the change unapplied.
- **It watches the pid, so you never have to guess whether the restart took.** After you
  confirm, the dialog polls a new `GET /api/plugin-upgrader/host` route once a second until
  a *different* pid answers, then reloads through the boot-document guard (the same one
  1.3.0 added), so the reload lands on a document the new host can actually serve. Two
  limits are deliberate: the pid is computed per request rather than cached, because a
  cached value would make a real restart look like a hang, and the whole wait is capped at
  two minutes before the dialog says the host has not come back.
- **The button is tied to the result, not to the colour of the banner.** `warn` also
  carries "this page has no install entry" and "a reload was stopped", and only one of the
  three is finished by restarting — so `restart-required` sets the flag and starting a new
  batch clears it.
- **A raster icon ships with the package.** `assets/icon.svg` stays the npm `./icon`
  export and the source of truth; `assets/icon-180.png` is a 180 px render of that same
  artwork produced by `scripts/render-icon.py` (Pillow, 4× supersampling), for the
  marketplaces that list plugins and only accept bitmap icons. Both files are in `files`,
  and the pack check now fails if the PNG goes missing.
- **`screenshots.json` lists the source-manager screenshot too.** It had been left at the
  two original images when 1.6.0 added the dialog, so every market that reads the list
  showed three features and two pictures.

## 1.6.2 — 2026-11-02

- **A DSH Store notice was re-checked against the current code, not taken at face value.**
  Issue #1550 listed eight reasons, but they were a scan of v1.0.1: four of them (the three
  missing runtime artifacts and the incomplete scan) and `prepare`/`engines.dsh` were all
  fixed in 1.5.0. Re-running the store's own review code against the current tree leaves
  one catalog reason this release could act on — the runtime dependency — and three
  capability signals (`files`, `network`, `credentials`) that are the plugin's actual job.
  Those three sit on the store's review list rather than its reject list, so they need a
  maintainer admission record, not a code change; rewriting the plugin to stop touching
  files, the network or the environment would be removing the feature.
- **`@deepseek-ai/schemastery` is a peer dependency, not a bundled one.** 1.6.0 declared it
  as a dependency so the `Config` schema would be built by the same library the loader
  validates with — but that argument points at a peer, not at a copy: a peer guarantees one
  instance, while a bundled copy can produce two. The host already ships it (`DSH desktop`
  depends on it directly and `dsh-plugin-manager` does too), so the package no longer pulls
  its own. It stays in `devDependencies` for building and testing.
- **The package now declares per-release DSH compatibility.** `dsh.compatibility.dshReleases`
  records `0.2.1-rc.5` as `compatible` — the release this plugin actually runs on. The two
  other releases in the rolling window (`0.2.1-rc.4`, `0.2.2-alpha.2`) are inside the
  `engines.dsh` range but were never exercised here, so they are deliberately left
  undeclared and read as `unknown`. `dshOperations` is left out for the same reason rather
  than filled with `passed`. This is Catalog metadata only; the host does not read it.
- **README gains a permissions / dependencies / external services / failure-bounds section**
  in both languages, so a review does not have to infer the blast radius from the source.

## 1.6.1 — 2026-10-30

- **The source test no longer calls a working mirror unreachable.** The probe tried
  `/-/ping` first and the registry root only if that failed, with 1500 ms for the whole
  thing. `registry.npmmirror.com` answers `/-/ping` in 3 to 15 seconds on some networks
  while its root answers in 0.3 s, so the mainland mirror — the mirror this feature exists
  for — came back as "unreachable", and so did `registry.npmjs.org` on a slow link at
  2.2 s. Both paths are now asked at the same time, the first 2xx wins, and
  `PROBE_TIMEOUT_MS` is 5 s for the whole probe rather than per request.
- **A failed test now says which failure it was.** A status line ("HTTP 503" — the host is
  up and unhappy) is reported ahead of a timeout, and a timeout is reported as
  `timed out after 5000 ms` instead of passing `AbortSignal.timeout`'s
  `The operation was aborted due to timeout` straight into the dialog.

## 1.6.0 — 2026-10-30

- **The install source is now a setting, not a file edit.** The Versions tab header
  carries a registry control: the official registry, the mainland mirror, whatever
  `pluginManager` is configured with, sources the user added, or an address typed in.
  The choice is written to the profile through the host's settings service, so it
  survives a restart and is the same in every browser — which is the part the plugin
  page's per-install registry choice never did (issue #1). The version list is re-read
  from the chosen source and every install passes it to the manager, so the list and the
  click cannot disagree about where a package comes from. "Follow pnpm's config" keeps
  the previous behaviour and is the default.
- **The control opens a dialog that manages sources, not just picks one.** It lists
  every source the tab can use — the two built-in addresses, the ones `pluginManager`
  is configured with, and the ones the user added — and each row can be tested against
  the host (`/-/ping`, falling back to the registry root) and switched to with one click,
  so "is this mirror actually up" is answered in the place the user picks it instead of
  by a failed install.
- **The built-in sources have no edit and no delete, by construction.** They are
  compiled in (`src/client/registry.ts` `WELL_KNOWN_REGISTRIES`) and never written
  into the saved list, so there is no row to edit or remove — not a disabled button
  that a later refactor could re-enable.
- **The settings are volatile `Config` fields**, which is the only shape the host
  exposes a form for: a plain field is invisible to the settings service, and a
  non-volatile write would restart the plugin. `src/host/config.ts` declares `registry`
  and `customRegistries`, `src/client/registry.ts` reads and writes them through
  `configForms`. A host without that service still renders the tab, with the source
  shown but not editable.
- **Custom sources are the second field**, `customRegistries`, so the list persists
  through the same settings write as the choice and is the same in every browser.
  Adding, editing and deleting all send the whole array: one bad element fails the
  write, so validating the list before saving and storing it verbatim afterwards keeps
  a click from half-applying. Deleting or editing the source in use also moves the
  choice, so an install can never be redirected to an address the list no longer holds.
- **`@deepseek-ai/schemastery` is a real dependency now.** It was already present
  transitively through `dsh-plugin-manager`, but a `Config` schema must be built by the
  same library the loader validates with, so it is declared rather than borrowed.

## 1.5.0 — 2026-10-30

- **The package now passes the DSH Store's fixed-commit review on everything a
  package can control.** The store reviews one commit's file tree, looks for the
  runtime files named by `files`, and refuses to run `prepare` to fill them in.
  Three changes follow from that: `lib/` is committed instead of ignored, the
  build moved from `prepare` to `prepack` (so installing no longer executes
  anything), and `engines` now declares `dsh` as well as `node`. Re-running the
  store's own review code against the staged tree drops the reasons from seven to
  three: the missing artifacts, the `prepare` lifecycle script, the undeclared
  DSH range and the incomplete scan are all gone.
- **A guard keeps the committed output honest.** `scripts/verify-build-committed.mjs`
  compares `lib/` on disk against the index and runs from `pnpm run check`, CI and
  the publish workflow — so a source change that forgets to rebuild cannot reach
  the registry. It needs the build to be reproducible to mean anything, which it
  is: two consecutive builds produce byte-identical output.
- **The three remaining reasons are the plugin's actual capabilities**, and the
  store routes those to its review lane rather than rejecting them: it reads and
  writes the profile manifest (`files`), it fetches packuments (`network`), and
  it reads the environment to find the profile (`credentials` — `DSH_PROFILE_DIR`
  and `DSH_PROFILE`, neither of which is a secret; the store's benign-variable
  allow-list names `DSH_HOME` but not those two).

## 1.4.3 — 2026-10-28

- **`AGENTS.md` records the behaviour that must not regress.** Eleven rules, each
  with the code location and the test that guards it: the `GH` links (rows *and*
  historical versions), the in-place version replacement, the manifest journal,
  the boot-document check before a reload, the `latest`-must-not-be-a-downgrade
  rule, the mirror-gap report, the install phases, the writer-lock message, the
  ban on upgrading itself, `bundle-in-use`, and the smaller conventions
  (loopback-only routes, one batch at a time, the concurrency cap, the enabled
  flag, never a blank failure reason, zh + en copy only). Both READMEs now link
  to it, and several statements that had drifted out of date were corrected: the
  packument timeout is 20 s (not 10), an upgrade no longer removes and reinstalls
  (the in-place route has run since 1.4.1), and there are four install phases
  rather than three.
- **The upgrade log now says what it is doing instead of looking like a
  removal.** A version replacement logs `install <name>@<new>` first, which the
  manager refuses with `already-installed` before pnpm ever runs, and then logs
  the retry — so a reader sees two installs with nothing in between and reads
  the gap as a removal. The refusal is now named (`already declared, so a plain
  install was refused; the bundle stays loaded`), the in-place line spells out
  that the bundle is not unloaded (`in place: no removal, the bundle stays
  loaded`), and the fallback that really does remove says so
  (`in-place replacement declined`). No behaviour changed: the in-place route
  introduced in 1.2.0 is still the first choice, and a real removal only runs
  when it declines.

## 1.4.2 — 2026-10-28

- **GitHub links are back on every row and every historical version.** The
  abbreviated packument form the registry serves to
  `Accept: application/vnd.npm.install-v1+json` carries no `repository` fields,
  so rows rendered without a repository link and the history drawer lost the
  per-version GitHub address. The registry reader now detects an abbreviated
  document whose versions lack repository metadata and re-fetches that package
  once in the full `application/json` form, merging the repository fields
  (homepage, bugs, repository) back into every version entry. Verified live:
  all 12 installed plugins resolve their `repoUrl`, and historical versions
  carry their own repository links again.

## 1.4.1 — 2026-10-28

- **The 1.4.0 repairs now actually run inside the desktop app.** Every profile
  path this plugin resolves went through `DSH_PROFILE_DIR` / `DSH_HOME` +
  `DSH_PROFILE`, but the desktop shell spawns the plugin host with the profile
  directory as the working directory and neither variable in the environment —
  so inside the real app both lookups missed and the host half of 1.4.0 (journal
  recovery, the writer-lock explanation, the install progress) was silently
  inert. The resolution now falls back to the working directory when its
  `package.json` parses and carries the `dsh.profile` key, so a random cwd is
  never mistaken for a profile.

## 1.4.0 — 2026-10-28

- **A failed upgrade can no longer leave the profile missing a dependency.** An
  in-place version replacement works by deleting the package's entry from
  `profile/package.json` so the manager's `already-installed` guard stops firing,
  then letting pnpm write the new version back. If the process dies inside that
  window — a restart, a crash, a killed pnpm — nothing on disk remembered the
  entry, and the package stayed on disk while being invisible to the manager.
  That is how a theme update removed the theme: the entry never came back, and
  the next `pnpm install` moved the orphan directory to `node_modules/.ignored`,
  after which the plugin could not be upgraded, removed, or even seen again
  without editing JSON by hand.

  The intent is now written to `package.json.upgrader-journal.json` *before* the
  entry leaves the manifest, and every load of this plugin repairs a record it
  finds: an entry still missing is put back at the range it carried, and one that
  pnpm did write is settled and the record cleared. Recovery is best-effort and
  never a precondition — a profile that cannot be repaired still loads the tab,
  which is the only way to fix it.

- **The panel now says what pnpm is doing, instead of showing one frozen label.**
  A lockfile verification is the longest phase on a cold profile and the least
  self-explanatory: it prints one line and then nothing for minutes while the tab
  sat on `准备中`. That phase is now named (`正在校验依赖锁文件`), and the newest
  line pnpm printed is shown live beside it — a registry timeout and a download
  both used to read as "installing", and only one of them means keep waiting. The
  staleness detector counts that line too, so a step that keeps printing no longer
  reports itself as stale.

- **A writer-lock timeout now explains itself.** The harness serializes writers of
  `profile/package.json` through a `package.json.lock` sibling, and the shared
  `atomic-write` helper gives a caller that states no budget two seconds. When an
  upgrade ran long enough for another writer to hold that lock, the tab reported
  `atomic-write: timed out waiting for the writer lock at …/package.json.lock` —
  which names a file and a pid that nobody watching the tab can act on. The
  message is now preceded by what it means and what to do: another operation is
  rewriting the manifest (wait it out), or the lock was never released by an
  upgrade that was killed (restarting DSH clears it). The original sentence is
  kept in brackets, because it is the string to search for in a log.

## 1.3.0 — 2026-10-27

- **A batch upgrade no longer greets the next start with a startup-error dialog.**
  The desktop shell builds the page from an injection table it takes from the Host
  once, when the Host starts, and serves that same table to every later document.
  It ends in the boot manifest, whose batch URLs carry a revision hash, and the
  Host keeps the response for the current revision plus exactly one previous one.
  An upgrade that replaces two or more plugins rotates that hash twice, so the
  table the shell still hands out names batches the Host has already dropped —
  fetching them gets a bare 404, every entry in the batch fails to load, and the
  shell reports `web boot: N entries did not activate` and shows a fatal dialog
  over a page that was working a second earlier. Nothing in a plugin can rebuild
  the table, and a second launch always starts from a fresh one, which is why the
  dialog looks so arbitrary.

  One thing made it likely: after replacing a theme plugin the tab reloaded the
  page itself to restore the theme's stylesheet, and that reload could land on a
  dead table. The reload now asks the Host first — a `HEAD` per boot batch — and
  when a batch is gone it says a restart is needed instead of walking into the
  fatal boot. An unclear answer (a refused socket, a 500) is not treated as a
  verdict, so a flaky moment never turns a working reload into a refusal.

- **A mirror that is behind no longer looks like an up-to-date package.** The tab
  reads its version list from the registry the profile installs from, and a mirror
  lags the registry it copies — sometimes by hours. The lag is invisible in the
  mirror's own document: it simply does not list the newer release, so the row
  shows an older `latest` and nothing hints that anything is missing. That matters
  because a version absent from the configured registry cannot be installed at
  all — pnpm resolves through it and fails with `ERR_PNPM_NO_MATCHING_VERSION`,
  which takes the whole command down, unrelated packages in the same batch
  included. Each row now also asks the upstream registry what it is missing above
  the installed version and names those releases, so "there is a newer version,
  your mirror has not caught up" reads differently from "nothing to do".

## 1.2.0 — 2026-10-27

- **A version replacement no longer makes the plugin disappear while it runs.**
  The manager refuses a spec whose package name is already in the profile's
  `dependencies`, and the documented answer is remove-then-install. But
  `removeBundle` deselects the bundle, so the plugin leaves the page for as long
  as pnpm takes — and a replacement runs pnpm twice, which on a slow mirror is
  minutes. An upgrade therefore looked like "the plugin vanished", and a failure
  in between left it that way.

  That guard reads `profile/package.json`, not the disk. Dropping just the
  dependency entry satisfies it, pnpm `add` overwrites the installed version, and
  the manager writes the entry back itself — so nothing is ever deselected and
  the plugin keeps loading throughout. Measured on this profile: **7.9 s instead
  of 4 m 42 s**, for the same single command that also used to be two.

  The removal path is still there and still used whenever the in-place attempt
  cannot be made to work (no profile directory, an unreadable manifest, a package
  that is not a plain dependency, a refusal or throw from the attempt itself).
  Every failed attempt restores the entry it dropped first, so a version that can
  only be replaced the slow way is never left worse off for having tried.

- **A batch upgrade no longer greets the next start with a startup-error dialog.**
  The desktop shell builds the page from an injection table it takes from the Host
  once, when the Host starts, and serves that same table to every later document.
  It ends in the boot manifest, whose batch URLs carry a revision hash, and the
  Host keeps the response for the current revision plus exactly one previous one.
  An upgrade that replaces two or more plugins rotates that hash twice, so the
  table the shell still hands out names batches the Host has already dropped —
  fetching them gets a bare 404, every entry in the batch fails to load, and the
  shell reports `web boot: N entries did not activate` and shows a fatal dialog
  over a page that was working a second earlier. Nothing in a plugin can rebuild
  the table, and a second launch always starts from a fresh one, which is why the
  dialog looks so arbitrary.

  One thing made it likely: after replacing a theme plugin the tab reloaded the
  page itself to restore the theme's stylesheet, and that reload could land on a
  dead table. The reload now asks the Host first — a `HEAD` per boot batch — and
  when a batch is gone it says a restart is needed instead of walking into the
  fatal boot. An unclear answer (a refused socket, a 500) is not treated as a
  verdict, so a flaky moment never turns a working reload into a refusal.

## 1.1.2 — 2026-10-27

- **A failed replacement no longer leaves the plugin unloaded and invisible.**
  Replacing a version means `removeBundle` first, and that deselects the bundle
  so the loader drops its rows. If the install that follows fails — a registry
  timeout, a killed pnpm, anything — the package was left in `dependencies`, on
  disk, and NOT selected: the plugin disappeared from the page entirely, and the
  only way back was the same toggle by hand. A failed re-install now re-selects
  the bundle before reporting, and says so in the log. The repair is skipped when
  the package is no longer installed at all, since selecting that would only fail
  louder.

## 1.1.1 — 2026-10-27

- **The row no longer offers to switch the running version to itself.** A
  path-installed bundle asked the registry for its version list but did not pass
  its installed version along, so no row was marked as the one loaded. The row
  the user is already on then drew a live "back to latest" button that pointed at
  that same version. Two fixes: the installed version is passed through for path
  installs too, and the button label no longer keys on "this is the latest
  release" alone — a row that is both current and latest reads "switch", disabled.

## 1.1.0 — 2026-10-27

The first published release since 1.0.2: the `1.0.3` entries below shipped in
this version, together with everything listed here.

- **Upgrading a theme plugin no longer leaves the page unstyled.** Replacing an
  appearance plugin (`dsh-dream-skin`, `*-skin-*`, `dsh-client-ui-theme`) unloads
  the code that injected its stylesheet, so the page snaps back to the host's
  default look. The settings are NOT lost — `dsh-dream-skin` keeps them in
  `$DSH_HOME/dream-skin.json`, outside the profile and written atomically, which
  is why that file survives an upgrade untouched — but the injected CSS and the
  `data-*` attributes on `<html>` lived only in the page, and the restarted
  plugin has no way to put them back without being asked. A batch that actually
  replaced such a plugin now says so and reloads the page once, after the plugin
  has restarted, so the look comes back from that file. The reload is skipped for
  failed steps, for steps that changed nothing, and for every ordinary plugin — a
  failed upgrade must not also throw the page away.
- **The upgrader's own row explains itself, and can update itself.** Both halves
  of "这个插件没法管理自己" were real, and they are different problems:
  - *The row was blank.* Installing as `link:`/`file:` made the overview skip the
    registry lookup entirely, so the row showed a version, an arrow with nothing
    after it, and no history. A path install now still reads the published list
    (the directory keeps its own version, which is what is actually loaded) and
    says so, instead of looking like a package that was never published. It stays
    non-upgradable: replacing a `link:` with a registry tarball is a different
    install, not an upgrade.
  - *It could not update itself.* A version change through the batch job starts
    with `removeBundle`, and removing this bundle unloads the very code that
    would run the install that follows — the batch dies with the plugin that was
    driving it, leaving the profile without it. The row now offers the page's own
    installer instead (`plugins.tab` owner prop `install`), which is owned by the
    plugin manager and therefore survives the unload. The batch and "Select all"
    skip this row for the same reason, so one click can no longer strand the
    profile.
- **The version list no longer silently disappears.** Several plugins drew no
  history button and no explanation, which looked like "this package has no
  published versions" — it was a failed registry lookup being swallowed. Three
  separate causes, all measured against `registry.npmmirror.com`:
  - **The tab asked for every package at once.** Eleven concurrent connections
    timed out at the 10 s deadline while the same eleven asked one at a time
    answered in under 1.2 s. Lookups now go through a four-at-a-time cap.
  - **The documents are large.** `billion-context` is a 26 MB packument and
    10 MB even abbreviated, so a healthy request could lose a 10 s race on its
    own. Lookups now ask for npm's abbreviated form
    (`application/vnd.npm.install-v1+json`, which keeps `time`, `engines` and
    `deprecated`), the deadline moved to 20 s, and a transport failure is
    retried once — a `UND_ERR_CONNECT_TIMEOUT` is socket contention, not a
    verdict about the package.
  - **The failure was invisible.** A row whose lookup failed is now drawn with
    the reason (`版本列表读取失败，点「检查更新」可重试`) instead of looking
    like a package with no history. A failed lookup is also cached for a shorter
    window than a successful one, so one bad render does not make the next
    mount slow too.
- **A mirror's stale `latest` tag no longer turns an upgrade into a downgrade.**
  npmmirror serves `@deepseek-ai/dsh-subagent-codex` with `latest: 0.0.1-rc.1`
  while the profile runs `0.2.1-rc.3`, so the row claimed the installed build
  was newer than latest and offered a downgrade as an upgrade. A tag that sorts
  below the installed version is now treated as broken and recovered from the
  published list, preferring a stable release over a prerelease. A prerelease
  that merely sorts above a healthy tag still does not steal `latest`.
- **An upgrade no longer dies on `bundle-in-use`.** Replacing a version means
  remove + install, and `removeBundle` only unloads a bundle it reads as enabled.
  A plugin that is disabled but still holds a live loader fiber therefore went
  straight to the "in use" check and was refused, which made every upgrade of a
  disabled plugin fail. The removal now clears that fiber and retries once.
- **The unload asks the right question.** 1.0.3's follow-up assumed
  `setBundleEnabled(name, false)` reloads unconditionally, so it would dispose the
  fiber. It does not: `selectBundle` returns early when the bundle is already
  deselected, so the manifest does not change, so `reconcileProfile` has no
  dropped row to dispose and the fiber survives — the retry then failed for
  exactly the same reason. The removal now reads `enabled` first and, for a
  bundle the manager already reads as disabled, re-selects it and deselects it
  again, which is the only form of the toggle that produces a change a live
  process can act on.
- **A refusal the host cannot fix says so.** A second `bundle-in-use` now comes
  back with the manager's code *and* a bilingual diagnostic ("the loader still
  holds its plugin row; restart DSH and upgrade again"), and the tab shows the
  diagnostic instead of the bare code. Retrying in the same process cannot clear
  it, so the panel has to name the one action that does. The re-select is also
  undone on the way out, so a failed upgrade never leaves the plugin enabled.
- **The primary button follows the theme.** Its label colour comes from
  `--dsw-alias-label-primary-inverted` instead of a hard-coded white, so it stays
  readable when the host theme uses a light primary fill.
- **Tests**: `test/install.test.ts` covers the replacement path (the remove +
  install fallback and its fresh request id, the unload retry, the
  already-disabled re-select including a refused one, the enabled-state restore,
  and the restart diagnostic on both refusal spellings); `test/registry.test.ts`
  covers the abbreviated request, the single retry, the shorter failure cache and
  the 404-is-not-contention rule; `test/overview.test.ts` fails if a page load
  stops respecting the cap; `test/shape-packument.test.ts` pins the stale-tag
  rule. `scripts/verify-overview-live.mjs` runs the built host half against the
  real mirror.

## 1.0.3 — unreleased as its own version

These changes were staged for 1.0.3, which was never published on its own; they
first shipped in 1.1.0.

- **Upgrades report what pnpm is doing.** The host subscribes to
  `plugin-manager/install-log` and `plugin-manager/install-state`, so pnpm's own
  output ("Verifying lockfile against supply-chain policies", `ETIMEDOUT` retries,
  registry fallbacks) now streams into the job log while the step runs, instead of
  only surfacing after it ends. An upgrade that sits for five minutes on the mirror
  retry ladder finally looks like what it is.
- **The progress bar is honest about long steps.** While a step is in flight the
  panel shows a live elapsed clock, the phase (`installing` / `applying` /
  `cancelling`), the registry attempt when a fallback is in progress, and an
  indeterminate bar. `done/total` only moves when a step really finishes, which
  previously left it pinned at 0% for minutes.
- **Cancel works at every stage.** The second install of a remove + install used to
  pass `requestId: undefined`, so that whole stretch was uncancellable; each install
  now mints its own id and the job reports it back. Cancelling also explains what
  happened: settled already, past the point of no return, or stopping now.
- **The heartbeat is a timer (2 s) instead of a per-step write.** A single step over
  the 15-minute stale window was declared abandoned mid-work, which both killed a
  healthy job and let a second batch start against the same profile.
- **A failed install no longer tries to restore the enabled state** of a package it
  never added, which used to report a second `operation-error` on top of the real
  failure.
- **The panel no longer sticks after a batch settles.** `submitJob` resolves only
  after the whole batch finished, and the tab wrote a fresh `queued` snapshot over
  the result, leaving the spinner and the disabled buttons behind until the tab was
  remounted.

## 1.0.1 — 2026-10-23

- **Rewritten in TypeScript.** The whole project is now typed; `pnpm run typecheck`
  covers both the host program and the tests.
- **The browser half is split into modules** (`src/client/`) instead of one 1100-line
  file: components, copy, styles, hooks, api and formatting each live on their own.
  esbuild bundles them back into the single `lib/client.js` the DSH client loader
  expects.
- **A real build step.** `pnpm run build` runs `tsc` for the host half and `esbuild`
  for the client half; `lib/` is the published artifact and is git-ignored.
- **`pnpm run dev` watches both halves.** `tsc --watch` keeps `lib/index.js` and
  `lib/host/**` current while the esbuild context rebuilds `lib/client.js`; a failed
  client build keeps the last good file on disk instead of truncating it.
- **pnpm replaces npm** as the package manager (`packageManager` is pinned);
  `pnpm-lock.yaml` is the lockfile CI installs from.
- `pnpm run check` now means typecheck + build + test, and CI runs it on every push.
- **The row checkbox is drawn by the plugin.** `<input type="checkbox">` rendered
  unchecked in the Harness window even when its `checked` state was set (the tick was
  painted by the native control the app's WebView never drew), so selection looked
  broken while the selection bar still counted the rows. The box is now a styled
  element driven by `aria-checked`, and it looks identical on every platform.
- **A 4.9× smaller package.** The published tarball drops from 196.5 KB to 50.4 KB
  because `files` no longer ships `screenshots/` (130 KB of storefront images),
  `screenshots.json`, `RELEASING.md` or `src/**/*.ts` — none of them are read at
  runtime, and the sources are on GitHub. Sourcemaps *are* shipped now: every
  `lib/*.js` ends with a `sourceMappingURL` comment, so leaving the maps out only
  produced 404s in the consumer's devtools.

## 1.0.0

First public release.

- **Versions tab** on the DeepSeek Harness Plugins page, next to *Installed* and *Discover*.
- **One-click upgrade** of every upgradable plugin, with progress, per-plugin results and failure reasons.
- **Multi-select upgrade**: tick a subset and upgrade only those.
- **Version history and rollback**: every published version with its publish date, engine requirement and deprecation notice; one click switches to it.
- **GitHub links**: `GH` opens the repository homepage, a version number opens that version's release page.
- Routes are loopback-only; the enabled / disabled state of a plugin survives an upgrade; one batch at a time with adoption of work in progress.

### Notes

- Switching versions is a remove + install, because `installBundle` refuses an already-installed package name (`already-installed`). The same path the official Update action takes.
- A version without its own git tag falls back to the repository's release feed, so no version link is a dead end.
