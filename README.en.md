# dsh-plugin-upgrader

[![npm](https://img.shields.io/npm/v/dsh-plugin-upgrader.svg)](https://www.npmjs.com/package/dsh-plugin-upgrader)
[![license](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](./LICENSE)
[![dsh.so install verified](https://cdn.dsh.so/badge/install/dsh-plugin-upgrader@0.2.1-rc.5.svg)](https://www.dsh.so/artifact/dsh-plugin-upgrader/)
[![dsh.so risk: low](https://cdn.dsh.so/badge/dsh-plugin-upgrader.svg)](https://www.dsh.so/artifact/dsh-plugin-upgrader/)
[![DSH Market listed](https://raw.githubusercontent.com/2BingLing/dsh-market/master/assets/readme/badge-listed-en.svg)](https://dsh.market/)
[![DeepSeek Harness Plugin](https://deepseekharnessplugins.com/api/badge/zuwenyin/dsh-plugin-upgrader)](https://deepseekharnessplugins.com/plugins/zuwenyin/dsh-plugin-upgrader)

> One-click upgrades plus version history and rollback for the DeepSeek Harness
> **Plugins** page.

DSH's built-in Plugins page installs, removes and lists plugins, but two things are
missing: upgrading everything at once, and going back to an older version. This
plugin adds a **Versions** tab to that page and fills both gaps.

English · [中文](./README.md)

![Versions tab](https://raw.githubusercontent.com/zuwenyin/dsh-plugin-upgrader/main/screenshots/history.png)

## Features

- **One-click upgrade** — bump every upgradable plugin to its newest version, with
  progress, per-plugin results and failure reasons.
- **Upgrades never unload the plugin** — a version replacement happens in place
  (see below), so the plugin is not torn down and reinstalled. When the profile's
  writer lock cannot be taken, or the in-place step is refused, it falls back to
  uninstall-then-install and says which reason it was.
- **Progress you can actually see** — the raw pnpm output (registry retries, lockfile
  verification), a live elapsed clock per step, an indeterminate bar while a step
  runs, and a cancel button that works.
- **No more idling through pnpm retries** — before a batch runs, pnpm's timeouts and
  retry spacing are tightened and written into the profile's `pnpm-workspace.yaml`, so a
  mirror timeout costs a few seconds instead of a minute. The supply-chain check still
  runs; only the waiting is cut. Same lockfile, cold check: over two minutes → around
  20 s; end to end 4m08s → 48.8 s. The "Retry waits" button on the Versions tab turns it
  off ([what that button is](#what-the-retry-waits-button-is)).
- **Multi-select upgrade** — tick any subset of plugins and upgrade only those.
- **Multi-select uninstall** — tick, press "Uninstall selected", see every name that is about to go
  before anything happens, then confirm. It is the only action on this page with **no undo**:
  an upgrade can go back to a previous version, an uninstall can only be reinstalled. That is why
  it is an outlined danger button rather than a second primary one, and why the dialog says so.
  Removal goes through the host's own `removeBundle` (the manager's real entry point, not a
  manifest edit of ours). Two bounds still hold: this plugin never takes part in a batch uninstall
  (it would delete the code running the batch), and rows with `removable === false` (shipped
  bundles, rows owned by another layer) cannot be ticked or removed. Three distinct refusals:
  `not-removable` (the host says this is not yours to delete), `stop-profile` (no HMR on this host
  and the profile starts this bundle — a restart does not help, uninstall it from DSH's own
  "Installed" page), `bundle-in-use` (restart DSH and try again).
- **Enable / disable** — every row carries an Enable / Disable slider switch that calls the host's own
  `setBundleEnabled` (the same switch as DSH's built-in Installed page). It changes only the
  bundle's enablement in the profile: no install, no uninstall, no pnpm. Rows the host marks
  `readOnlyReason` (required by plugin management, or unaddressable by the profile patch) have a
  locked switch with the reason in its tooltip; a bundle whose configuration fails to read can
  still be disabled, but not enabled. `restart-required` raises the "Restart DSH" button;
  `overridden` says plainly that the switch was saved but is overridden by a higher layer.
- **Version history / rollback** — expand any plugin to see every published version
  (with publish date and engine requirement) and switch to it in one click. Every
  version is first checked against the **DSH you are actually running**: releases
  this runtime cannot install are marked and their switch button is disabled (the
  host's gate refuses them only after the bundle has been unloaded).
- **GitHub links** — the `GH` button opens the plugin's repository; clicking a
  version number opens that version's GitHub release page.
- **A lagging mirror is named** — versions published upstream but not yet mirrored
  are listed separately instead of the row pretending to be current.
- **Pick your own source** — switch the npm registry from the top of the Versions tab
  (official, the mainland mirror, or an address you type). The version list is re-read
  from the new source immediately and installs follow it; the choice is written to the
  profile, so it survives a restart and is the same in every browser.
- **Manage sources in a dialog** — the Registry button opens a dialog listing the
  built-in sources, the ones `pluginManager` is configured with, and the ones you added.
  Built-ins cannot be edited or deleted; your own can. Every row can be tested on its
  own, and so can the source currently in use.
- **It restarts for you when a restart is needed** — when a result comes back
  `restart-required`, the banner grows a "Restart DSH" button that explains why this
  particular change has to wait. On the desktop app (Windows) pressing "Restart DSH"
  really does it: the host sends out a helper that leaves the process tree, waits for the
  answer to land, then closes the whole app and opens it again, back in a few seconds
  with its window in front (`--updated` on the start line — the one flag the shell reads
  before it takes focus). A
  host started from a terminal has nobody to start it again, and that case gets the
  copyable command instead — no pretending. When you restart by hand the page still
  watches the host's pid and reloads only once a different process answers.
- **When the newest release cannot run here, it names the one that can** — the host's
  compatibility gate speaks only after the bundle has already been taken down, so a
  `latest` your DSH refuses must never turn the row into a dead button. The tab computes
  the highest release above the installed version that this runtime can actually
  install, the button reads "Upgrade to 1.1.0", and batch upgrades go to the same
  target. That recommendation never goes above `latest`, so a prerelease published
  after the tag cannot be promoted by this page.
- **The version you are already running can be the incompatible one** — the rule above
  is computed from `latest`. If what is *installed* declares a DSH range the host has
  been outside since your last DSH upgrade, the plugin is most likely not loaded at
  all, and an upgrade button does not fix that. Such a row says so on its own line.
- **A "needs attention" count that can reach zero** — a fourth header stat counts only
  the plugins actually broken in this profile: an installed version outside its range, a
  lagging mirror, a version that could not be read, a build waiting for approval.
  Clicking it filters the list, and it stacks with the search box. It deliberately
  excludes "an update exists that you cannot install": that is not a state you can fix,
  and counting it would keep the number above zero forever.
- **Copy diagnostics in one click** — DSH version, registry, every row with its versions
  and every problem, as markdown for an issue. Built entirely on the client: no new
  route, no new request, no new capability declaration.
- **The footer names the DSH you are running** — every compatibility judgement in this
  tab is based on it, and when it cannot be read the footer says so rather than leaving
  the space blank, because "unknown" must not look like "compatible".

![Source manager](https://raw.githubusercontent.com/zuwenyin/dsh-plugin-upgrader/main/screenshots/sources.png)

> **Changing this repo? Read [AGENTS.md](./AGENTS.md) first.** It lists the behaviour
> that already works and must keep working, with the code location and the test that
> guards each one. Two of those features (the `GH` links and the in-place upgrade)
> have already been lost once by accident.

## Where it shows up

A **Versions** tab appears next to *Installed* and the market tab on the Plugins
page (that tab is **Market** with `dshmarket` installed, and **Discover** in DSH's
own market page):

- Header counts: needing attention / upgradable / installed / version count
  (the first is a button: it narrows the list to the broken rows and stacks with the
  search box)
- The header **Registry** control opens the source dialog:
  - built-in sources (official registry, mainland mirror): switch to and test, never edit
    or delete
  - sources from `pluginManager`: use one directly, or keep it in your own list
  - sources you added: edit and delete; deleting the one in use falls back to
    *Follow pnpm's config*
  - **Test** on a row asks `/-/ping` and the registry root at the same time and keeps
    whichever answers first, with a 5 s budget for the whole probe (a sequential probe
    reported mainland mirrors as unreachable — their `/-/ping` can take 15 s while the
    root answers in 0.3 s), and shows the verdict under that row
  - the footer's *Follow pnpm's config* keeps pnpm's own registry (usually `.npmrc`)
- The **Retry waits** pill next to it says whether the next batch will shorten pnpm's
  timeouts and retry spacing, and pressing it switches to *pnpm defaults* so it stops
  (see [What the "Retry waits" button is](#what-the-retry-waits-button-is))
- **Upgrade all** handles every upgradable plugin; the selection bar below handles
  **Upgrade selected** and **Uninstall selected** — the two buttons count separately,
  because a row can be upgradable but not removable (shipped plugins, rows owned by
  another layer) and a row can be removable without having a newer version
- **Check for updates** bypasses the 5-minute registry cache
- The search box filters by package name
- The footer names the DSH version this page read, and which registry the list came from
- **Copy diagnostics** turns the versions, the registry and every row's problems into
  markdown, ready to paste into an issue
- One row per plugin; **history (n)** expands the full version list
- `GH` opens the repository homepage (hidden for plugins without one)
- Each version number is itself a link to GitHub:
  - the version was tagged → `releases/tag/v<version>` (the tag list is consulted, so
    a guessed, dead link never reaches the page)
  - the version was not tagged, or the GitHub list is unreadable (rate limit,
    offline) → the repository's `releases` feed

![The selection bar: upgrade selected, or uninstall selected](https://raw.githubusercontent.com/zuwenyin/dsh-plugin-upgrader/main/screenshots/selection.png)

## What "needs attention" means

The header number counts only the plugins that are **actually broken in this profile and
that you can do something about**. Four conditions, and any one of them counts
(`needsAttention()`, see [src/client/diagnostics.ts](./src/client/diagnostics.ts)):

| Problem | When it appears | What the row shows | What you can do |
| --- | --- | --- | --- |
| Installed version is incompatible | the DSH range declared by the *installed* version is not satisfied by the current host — the plugin is most likely not loaded at all | red line: "the installed 1.0.0 requires DSH ≥…, this host does not satisfy it" | expand **history (n)** and pick a compatible version, or move DSH into that range |
| Mirror behind | the official registry has a publish your mirror has not synced yet; selecting it fails inside pnpm with `ERR_PNPM_NO_MATCHING_VERSION` | red line: "the mirror has not synced these published versions, they cannot be installed" plus the version numbers | switch source (header **Registry**), or wait for the mirror |
| Version unreadable | registry timeout / rate limit, or a package that was never published | red line with the reason; network-shaped failures also get a **Retry** button | press **Retry** for network problems; if it keeps failing, switch source |
| Build waiting for approval | `allowBuilds` still holds a placeholder, so the install fails halfway through | yellow banner: the package (`dsh-xdpool@2.6.4`) and **Approve and restart** | press it. **One at a time** — approving means agreeing to run code that package ships and runs at install time |

**Deliberately not counted** (counting either would keep the number above zero forever):

- **latest cannot be installed** (`blocked`): there is a newer version you do not need right
  now, and the row already says so
- **an upgrade is available** (`upgradable`): that is good news, not a problem
- **where the version comes from**: a package installed with `link:` / `file:` (this plugin
  itself, when you are developing it), a `git:` or tarball install, or a bundle that ships
  inside the installation all receive a sentence such as `local path install: …`. That line
  explains the **source** of the version; it is not a fault, and there is no button to press.
  Only a package whose version would actually be looked up in a registry counts here

Pressing **needs attention n** leaves only those rows, stacked with the search box. When
there are none it says "nothing needs attention" rather than "no match" — you were not
searching for anything at that moment, and that is good news.

## What the "Retry waits" button is

In one sentence: **it stops pnpm from sitting idle, without changing what pnpm checks.**

The slow part of an upgrade is never the download — it is the check that runs before it.
pnpm 11 takes every entry in the lockfile and asks the registry about it again ("is this
version still there, does it pass the supply-chain policy?"), and it asks 64 of them at
once. Mirrors in mainland China do not love that burst of parallel connections, so a few
requests time out. pnpm's default reaction to a timeout is to **wait**: ten seconds, retry,
then one minute, retry. Thirty seconds of work turns into two or three minutes, and on
screen it looks exactly like a hang.

While the button reads **Retry waits · shortened**, the plugin appends four numbers to the
profile's `pnpm-workspace.yaml` **before** your next batch:

| Key | Value | What it controls |
| --- | --- | --- |
| `fetchTimeout` | 30000 | a wedged connection is abandoned after 30 s (pnpm's default is 60 s) |
| `fetchRetries` | 4 | at most four attempts after a failure |
| `fetchRetryMintimeout` | 500 | the first retry waits half a second |
| `fetchRetryMaxtimeout` | 2500 | later retries wait at most 2.5 s, never a whole minute |

**Not one check is skipped.** Only the waiting changes: if nobody answers, try again right
away instead of standing there for a full minute. Measured on one machine against one
mirror: a cold lockfile verification went from 2m15s to 22–26 s, a real `pnpm add` from
4m08s to 48.8 s, and `ETIMEDOUT` from 22 occurrences to zero.

What it **does not** touch: `minimumReleaseAge` (pnpm 11's defence against a freshly
published malicious package) and `trust-lockfile`. Turning those off is much faster still,
but that trades security for speed, and that call belongs to you, not to an upgrade plugin.

### The button's two states

- **shortened** (the default): before the next batch, whichever of the four keys is
  missing gets appended.
- **pnpm defaults**: nothing is written any more. **Lines already written are not
  deleted** — they are ordinary settings in your own file, and the plugin does not tidy
  them up behind your back. To undo it, delete those four lines by hand, or restore the
  `pnpm-workspace.yaml.upgrader-bak` copy taken before the first change.

Either state only affects **future** batches. The choice lives in the profile, applies
immediately, and needs no restart.

### How careful the write is

pnpm appends to that same file itself (`allowBuilds`, `minimumReleaseAgeExclude`), so the
plugin makes the smallest edit that can work:

- only **missing top-level keys are appended**; existing lines are not touched, reordered,
  or re-serialized
- a hyphenated `fetch-retries: 5` you wrote by hand counts as already set, so no
  `fetchRetries: 4` is appended on top of your choice
- **one write per batch**, not one per plugin
- if the profile's writer lock cannot be taken, **not one byte** is written; that batch
  still runs, just slower
- the first change leaves a `pnpm-workspace.yaml.upgrader-bak` copy, and a failed backup
  abandons the write
- any failure is one line in the job log and **never** interrupts the upgrade: this is a
  speed-up, not a precondition

The job log says which of the three things happened:
`pnpm retry settings: added fetchRetries, … to pnpm-workspace.yaml`,
`already set` (all four were there), or `left alone — lock-busy` (nothing written, plus why).

One side effect worth knowing: once those four lines are in the profile, **every** pnpm in
that profile reads them, including a `dsh plugin add` you run in a terminal — so terminal
installs get faster too.

## Install

Search `dsh-plugin-upgrader` on the Plugins page's market tab (**Discover** in DSH
itself, **Market** with `dshmarket` installed) and hit install.
On the desktop app use its own plugin manager — the CLI cannot change the profile
an app has open.

With the `dsh` CLI (swap `web` for your profile name):

```bash
dsh plugin --profile web add dsh-plugin-upgrader
```

From source:

```bash
git clone https://github.com/zuwenyin/dsh-plugin-upgrader.git
cd dsh-plugin-upgrader
dsh plugin --profile web add "$PWD"
```

Open the Plugins page and the **Versions** tab is there. No build step, no restart.

## How it works

A browser tab cannot read the profile's dependency list and cannot reliably reach
npm (CORS, private registries, tokens), so every package operation happens on the
host half:

| Route | Purpose |
| --- | --- |
| `GET /api/plugin-upgrader/overview` | installed plugins plus their published versions (registry packument, 5-minute cache, 20-second timeout, at most 4 concurrent) |
| `POST /api/plugin-upgrader/job` | queue a batch of upgrade / switch / remove / enable / disable steps, return a job id immediately |
| `GET /api/plugin-upgrader/job?id=…` | poll progress, current phase, elapsed time, per-plugin results and the live log |
| `POST /api/plugin-upgrader/cancel` | abort the step in flight, whichever install is running |
| `GET /api/plugin-upgrader/host` | this process's pid and how it was started, for the "restart DSH" dialog |
| `POST /api/plugin-upgrader/restart` | restart DSH (desktop, Windows): `202 { restarting: true }`, `409 { error: 'busy', id }` while a batch is running, or `409 { error: 'restart-unsupported', kind }` when this host cannot be restarted from here |

Every route is loopback-only: a batch installs packages, so a paired remote device
or a cross-site page must never reach it.

### Why an upgrade does not unload the plugin

`pluginManager.installBundle` refuses a spec that names an already-installed
dependency (`already-installed`), so pnpm never runs. The order is therefore:

1. **Install directly first.**
2. When that is refused, drop the dependency entry from the profile `package.json`
   (journal first) and install again — pnpm writes the new version back, the plugin is
   **not unloaded**, the loader keeps its instance, and no enabled state has to be
   restored.
3. Only when step 2 declines (unreadable manifest, no writer lock, failed install,
   refusal) does the old remove + install path run, and the log names which one it was.
   The previous version is reported back so the UI can warn about a downgrade.

Step 2 edits `package.json` under **the harness's own writer lock** (`package.json.lock`),
the same one `plugin-manager` takes. If the lock cannot be taken it gives up within a
second and writes **not one byte**, then takes the always-correct fallback path — far
better than slipping an edit into somebody else's read-modify-write and losing the entry.

> The code shipped in 1.2.0, but on the desktop app it **never actually ran** between
> 1.2.0 and 1.4.0: `profileDirFrom()` only knew the environment variables
> (`DSH_PROFILE_DIR` / `DSH_HOME` + `DSH_PROFILE`), and the desktop shell exports none of
> them (it starts the host with the profile directory as its working directory), so step 2
> bailed on its first line and every upgrade quietly took the remove + install path.
> 1.4.1 added the working directory fallback; since 1.8.2 the directory comes straight
> from the `profileContext.dir` the host injects, and the environment path is gone
> entirely (see "Permissions, dependencies and external services" below).
> See item 2 of [AGENTS.md](./AGENTS.md), "replacing a version does
> **not** uninstall first".

### Why an uninstall is a separate entry point

The upgrade pipeline promises one thing: the named version ends up on disk. That is why it is
full of "put back what broke" paths — an error in the result enters recovery, a package still on
disk gets re-selected, a package already gone is reinstalled at the old version. For an upgrade
that is right; for an uninstall it is exactly backwards: **a refused uninstall would quietly
reinstall the package the user just asked to be rid of.**

So removal does not go through that pipeline. It is a second, smaller entry point (`removeStep`)
with one rule: delete it, or say why it was not deleted — never install anything. The one piece it
reuses is the `bundle-in-use` self-heal that already existed (`setBundleEnabled(true)` then
`false` when the bundle reads as disabled, plain `false` otherwise, then one retry). It also does
not touch the profile `package.json` or the journal: removal calls the host's own `removeBundle`,
the manager's real entry point, while the manifest patch above belongs to in-place replacement.

### An interrupted upgrade repairs itself

Step 2 edits the profile `package.json` inside the window where the dependency entry is
gone and the new version is not written yet. A process killed in that window leaves the
plugin out of the manifest — uninstallable in effect. So a journal
(`package.json.upgrader-journal.json`) is written before the drop: the next plugin load
reads it, restores the entry when the manifest really lacks it, merely clears the record
when the install landed, and ignores a record that no longer describes the manifest.
A failed repair only logs; it never stops the tab from loading.

The record is only cleared once the entry is **confirmed back on disk under the lock**.
A restore that cannot take the lock fails and leaves the record for the next load:
clearing it after failing to write is exactly how a profile stops being repairable.

### Repairing the profile's `link:` entries before a batch

When the profile directory is reached through a junction (for example,
`D:\DSH` → `D:\MySoftWare\DSH`), pnpm resolves a relative `link:` in
`pnpm-lock.yaml` against the **real** path. A relative link written for the logical
path (such as this plugin's `link:../../../DeepseekHarnessWorkspace/...`) then points
somewhere else; the next `pnpm add` re-links `node_modules/dsh-plugin-upgrader` to a
missing directory, the host can no longer resolve the bundle on reconcile, and the
plugin — together with the Versions tab — disappears.

So the profile's local links are repaired from `package.json` (`src/host/links.ts`)
when the plugin loads, and again before the first pnpm run of every batch (upgrade
or uninstall): a relative `link:` /
`file:` spec whose logical and real resolutions disagree becomes absolute; the
matching lockfile entry's `specifier` / `version` is rewritten to resolve from the
real profile directory; and a dangling or wrongly pointed `node_modules` link is
rebuilt. Only local-path dependencies are touched; every other dependency's value is
preserved and unmatched lockfile lines stay byte for byte (when `package.json` does need
an edit it is rewritten in DSH's 2-space format); a profile that is already consistent
is not written at all. At load it is best effort: a repair, or a failure to repair, is
only logged and never blocks loading. If a needed repair cannot be applied before a
batch, the batch **stops before any plugin is changed**, and the batch log and banner say
why. When the profile, manifest or lockfile cannot be read, or the writer lock is held,
the pass logs `left alone` and the batch proceeds for pnpm to decide. This is not a DSH
version compatibility problem and needs no version exemption.

### Preserving the enabled flag

Removing a plugin drops its enabled / disabled state, so any step that really removes
one re-applies `setBundleEnabled` with the state it had before the upgrade. A disabled
plugin stays disabled after being upgraded.

### Why an upgrade sometimes takes minutes

Not this plugin: pnpm. Before installing, pnpm 11 re-checks every lockfile entry
against the registry (`Verifying lockfile against supply-chain policies`), and a
mirror such as `registry.npmmirror.com` answers `ETIMEDOUT` for plenty of packages,
which starts a 10-second → 1-minute retry ladder. The fallback path that really removes
and reinstalls costs two pnpm runs.

The old build showed nothing during that time and moved the bar once per completed
step, so it read as a hang. The host now subscribes to
`plugin-manager/install-log` and `plugin-manager/install-state` and streams pnpm's
own output, the phase and the retry count into the job log, while the panel shows an
elapsed clock and an indeterminate bar — a slow install looks like a retrying one
instead of a frozen 0%.

There are four phases: `verifying` (checking the lockfile) → `installing` →
`applying` / `cancelling`. The lockfile line can sit unchanged for minutes and reads
exactly like a hang, which is why it gets a phase name of its own.

The phase is read from *pnpm's own words*. The host announces `installing` before pnpm
even starts, so pnpm's later verification line still has to be able to name the phase
as `verifying` — until it gives the verdict (`✓ Lockfile passes supply-chain policies`).

The phase says where pnpm is, not *what* it is doing: `pnpm remove` verifies the lockfile too
and reports `installing` just the same. So the host also reports the step's verb (upgrade /
switch / remove) and the panel takes its wording from the verb and the phase together — a
removal reads as uninstalling and gets its own slow hint, and only the phases that really
mean the same thing (`applying`, `cancelling`, `verifying`) are shared.

"Is it still working?" is asked of the *host*, not of pnpm. pnpm stays quiet for a
minute during a registry retry, which is normal; judging a stall by "the log did not
change" reported healthy upgrades as stuck. The host re-stamps a heartbeat every two
seconds and the panel judges liveness by that, so only a host that really stopped
reporting is told so.

Two related bugs fixed with it:

- The heartbeat is a timer (2 s), no longer a write per completed step. A single step
  lasting over 15 minutes used to be declared abandoned, cancelling a healthy job and
  letting a second batch start on the same profile.
- The reinstall on the fallback path passed `requestId: undefined`, making that
  stretch uncancellable. Every install now has its own id, so cancel works throughout.

### Where that extra minute goes: pnpm's retry ladder

(For the plain-language version, see [What the "Retry waits" button
is](#what-the-retry-waits-button-is); this section records the trade-off and the numbers.)

The slow part is not the download. It is pnpm's *retry backoff*. Verifying each lockfile
entry hits a stable `ETIMEDOUT` on a mainland mirror, and pnpm's defaults back off from
10 seconds, doubling to a 60-second ceiling — every timeout really waits that long. With
90-odd entries, a handful of misses eats two minutes: a cold check of a 91-entry lockfile
measured 2m15s, of which under 30 seconds was work.

So before a batch runs, four keys are added to the profile's `pnpm-workspace.yaml`
(only the ones that are missing; existing lines are never touched):

```yaml
fetchRetries: 4
fetchRetryMintimeout: 500
fetchRetryMaxtimeout: 2500
fetchTimeout: 30000
```

**The timeout and the backoff have to move together.** Tightening only the backoff still
costs 43 s; shrinking only the timeout leaves 2m14s (the default timeout is 60 s, so a
stuck connection is waited out in full); both together give 21–26 s. On one machine and
one mirror, end to end: 4m08s → 48.8 s, with `ETIMEDOUT`s dropping from 20-odd to zero.

The supply-chain check itself still runs — it just stops idling. `minimumReleaseAge`
(pnpm 11's "a dependency must be 24 hours old" anti-poisoning gate) and `trust-lockfile`
are deliberately left alone: switching them off would be faster, but that trades safety
for speed and is not this plugin's call to make.

The write is bounded: if the profile writer lock cannot be taken, nothing at all is
written; the first change leaves a `pnpm-workspace.yaml.upgrader-bak` copy; only missing
top-level keys are appended, never reordered or rewritten. A batch writes once. The
"Retry waits" button on the Versions tab turns it off — which only stops future writes
and **does not delete lines already there** (deleting them by hand does the same thing).

### A writer-lock timeout in plain words

The harness serializes writers of the profile `package.json` through a sibling
`package.json.lock`. The manager's own budget is 120 seconds, while `atomic-write`
defaults to 2 seconds for a caller that states none, so this shows up:

```
atomic-write: timed out waiting for the writer lock at …/package.json.lock
```

That sentence names a file and a pid and nothing a reader can act on. The failure now
reads the lock first and says either "another operation is rewriting it, retry once it
finishes" or "the lock was never released, restarting DSH clears it", keeping the
original in brackets so it stays searchable.

### Its own row cannot upgrade itself

The first thing the batch path does is uninstall, and that would unload the very code
running it. So *Upgrade all* never includes this plugin, and its own row goes through
the Plugins page's own installer instead; a page that offers no install entry says so
rather than showing a button that cannot work.

### One batch at a time

The host runs one job at a time. A second submission gets `409 busy` with the id of
the job that is running, and the UI **adopts** that batch instead of showing an
error:

- opening a second Plugins tab, or clicking *Upgrade all* while a batch runs, shows
  the running batch
- `overview` carries an `active` field, so a freshly mounted tab reconnects to work
  in progress
- a job re-stamps a heartbeat every 2 seconds; a job left behind by a host restart is
  declared abandoned once the heartbeat goes stale, so it cannot block every later
  upgrade with a permanent `busy`

A restart interrupts the job in flight; the UI reports that as a failure rather than
spinning forever.

## Permissions, dependencies and external services

This section states the capabilities the plugin actually uses, so a review or a bug
report does not have to read the source to find out.

### What it touches

| Capability | Scope | Notes |
| --- | --- | --- |
| Files | **the profile directory only** | Reads and writes `package.json` and `pnpm-lock.yaml` (only the `specifier` / `version` of local `link:` / `file:` entries), writes `package.json.upgrader-journal.json`, reads and briefly takes `package.json.lock`, appends pnpm's retry settings to `pnpm-workspace.yaml` with a `.upgrader-bak` copy, and reads or rebuilds links under `node_modules`; reads stat/realpath of link targets (which may lie outside the profile) but writes nothing outside it. No filesystem walking |
| Network (outbound) | the configured npm registry, the GitHub API | `GET` only, see below |
| Commands | **only when "Restart DSH" is pressed** | No pnpm runs from here (installs go through the host's `pluginManager`). The one spawn is the restart: a helper script is written and sent out of the process tree with `start "" /b` inside a `cmd.exe /c` line, and it kills the whole app and starts it again. The line that starts the app clears `ELECTRON_RUN_AS_NODE` first, or the app would come back headless, and passes `--updated`, or the window comes back behind whatever else is open. Only desktop + Windows gets there; everywhere else shows you the command to run yourself |
| Credentials | **none** | No tokens, no `.npmrc` reads, no authentication. Private registries rely on pnpm's own configuration |
| Host plugin manager | the host's `pluginManager` service | Installs, removes, and enables/disables bundles through `installBundle` / `removeBundle` / `setBundleEnabled` (toggling writes only the profile switch and lets the host recompose plugins); reads `enabled`, `removable`, `readOnlyReason`, and `error` through `listBundles` |

The registry choice (`registry` / `customRegistries`) and the retry-tuning switch
(`pnpmTuning`) are written into the profile's `cordis.patch.yml` by the **host's settings
service**, not by the plugin editing files: the plugin only calls `configForms.set()`.
(The four pnpm keys in `pnpm-workspace.yaml` are a different matter — those the plugin
does append itself, with the minimal edit described in [What the "Retry waits" button
is](#what-the-retry-waits-button-is).)

The profile directory is the `profileContext.dir` the host injects; the plugin reads
**no environment variable at all**. In a desktop shell (or any host without that
service) it falls back to "does the working directory look like a profile" — it reads the
`dsh.profile` field of `cwd/package.json` rather than guessing a path.

### External services

| Target | Purpose | On failure |
| --- | --- | --- |
| `{configured npm registry}/{package}` | packument fetch, to list published versions (5 minute cache, 20 second timeout, at most 4 concurrent) | that row shows `versionError` and a retry entry; other rows are unaffected |
| `https://registry.npmjs.org/{package}` | only when the configured registry is not the official one: an extra upstream check that reports a lagging mirror | an unreadable upstream means "no gap", never "everything is missing" |
| `https://api.github.com/repos/{owner}/{repo}/tags?per_page=100` | tag list, to decide whether a version can link to `releases/tag/v…` (30 minute cache, 8 second timeout) | falls back to the `releases` list; never guesses a tag that 404s |
| `{the address being tested}/-/ping` and its root | *Test* in the Registry dialog probes both **concurrently**, first 2xx wins (5 s budget for the whole probe) | reports the most specific reason: status code first, then timeout, then the raw network error |
| the local DSH web server | the plugin's own six `/api/plugin-upgrader/*` routes | — |

The default registry is whatever pnpm is configured with (usually `.npmrc`); the
**Registry** button on the Versions tab switches to the official registry, mainland
mirror, or a source you add yourself. **No telemetry** of any kind is sent.

### Dependencies

There are **no bundled runtime dependencies**. The single external module,
`@deepseek-ai/schemastery` (used for the Config schema, `>=3.18.5 <4.0.0`), is declared in
`peerDependencies` and supplied by the host: DSH desktop ships it as its own dependency
and first-party packages such as `dsh-plugin-manager` depend on it too, so it always
resolves inside a profile. The range spans all of 3.x because the host already installs
3.19.0, where `~3.18.5` would raise a peer mismatch. The copy needed for building and testing lives in
`devDependencies`.

The remaining `devDependencies` (TypeScript, esbuild, `@types/*`, `@deepseek-ai/dsh-*`)
are development-time only and are not part of the published tarball's runtime.

### Failure bounds

- **One batch at a time**: a second submission gets `409 busy`; the UI adopts the batch
  that is running instead of reporting an error.
- **A job heartbeats every 2 seconds** and is declared abandoned after 15 minutes of
  no progress, so it cannot occupy the slot forever. A host restart interrupts the job
  in flight and the UI reports that as a failure.
- **Writer lock**: the manager's own budget is 120 seconds; a timeout is translated
  into who holds the lock and whether a restart clears it. The in-place path needs that
  same lock, gives up within a second, and falls back to remove + install rather than
  editing somebody else's manifest.
- **A failed upgrade**: the in-place path journals the dropped dependency before
  removing it and restores it on failure; a killed process is repaired on the next
  load. A restore that cannot take the lock keeps the record instead of clearing it,
  so the next load repairs it. The plugin stays installed and keeps its enabled state.
- **A failed uninstall** says which of three refusals it hit, and **never** reinstalls
  the package to "recover" — that would quietly undo what the user was just told would
  happen. `not-removable` refuses before pnpm starts at all; `stop-profile` says a
  restart does not help and points at the entry point that does work; `bundle-in-use`
  (the loader still holds a fiber) first clears its own jam — `true` then `false` when
  the bundle reads as disabled, plain `false` otherwise — retries once, and only then
  asks for a restart. On failure the package is still there and nothing was toggled.
- **A rollback that lands but cannot activate** is reported as exactly that: the old
  version is back on disk, the host did not load it, and the panel tells you to
  re-enable it from the Installed tab instead of installing it again (which would
  return `already-installed`). "Rolled back" is only claimed when the plugin runs.
- **Unreachable registry, rate-limited GitHub, offline**: every one of them degrades to
  "this one thing could not be read, here is why, retry", never to a silent "no new
  version" or "no version history".

### DSH compatibility

Node.js `>=20` and DSH `>=0.2.1-rc.3 <0.5.0-0` (the `engines` field).
`dsh.compatibility.dshReleases` records **only the releases actually exercised**:

| DSH release | Status |
| --- | --- |
| `0.2.1-rc.5` | compatible |
| `0.3.0-rc.2` | compatible |
| `0.3.0-rc.3` | compatible |
| `0.4.0-rc.1` | compatible |

The other releases inside the `engines` range (such as `0.2.1-rc.4` and `0.2.2-alpha.2`)
were not each exercised, so they are **not** listed (an undeclared release reads as `unknown`). These
are **source-side compatibility declarations**, not a substitute for per-operation
acceptance. `dshOperations` (install / start / uninstall / rollback) follows the same
rule: left out rather than filled with `passed` before there is a per-release run behind
it.

### Whether each version matches the DSH you run

DSH checks a plugin's declared DSH requirement at install time and **refuses** the install
when it does not hold. That check happens after the version has been taken out on the
older replacement path, which is how "I clicked switch and the plugin disappeared" really
happened. The page therefore reaches the verdict first, under exactly the host's rules:

- when the manifest declares `engines.dsh`, that range alone decides and
  `peerDependencies` are ignored;
- otherwise every `peerDependencies` range on `@deepseek-ai/dsh` and
  `@deepseek-ai/dsh-*` must hold, with `workspace:^` / `~` / `*` meaning "this very
  runtime";
- prereleases take part in matching (`includePrerelease`), as they do at the gate.

Both directions are covered: after DSH moves forward, releases in the history that no
longer admit this runtime are marked "not for this DSH" and their switch button is
disabled; while DSH stays behind, a `latest` that this runtime cannot install stops
counting as an upgrade, and the row says which range it wants instead.

The runtime version is read from **the host's own entry point**, not from the profile: a
profile's `@deepseek-ai/dsh-app-boot` is a link into an npx cache and measured
`0.1.2-rc.1` against a runtime that reports `0.2.1-rc.5`. When it cannot be read, nothing
is marked — a guessed version would call installable releases uninstallable.

The matcher is implemented in `src/host/version.ts` and was checked against `node-semver`
over 49 ranges × 41 versions (2035 pairs, all agreeing). The `semver` package is not
pulled in because one more runtime dependency is one more supply-chain review, and the
only semantics needed here are the `includePrerelease` ones.

## Project layout

```
dsh-plugin-upgrader/
├── AGENTS.md             **read before changing code**: the rules plus their guard tests
├── docs/rules/           one detail page per rule (the incidents, line audits, archived text;
│                         read on demand — never auto-loaded)
├── src/                  sources (TypeScript)
│   ├── index.ts          host entry: route registration, job scheduling
│   ├── host/             host-side logic (Node, no DOM)
│   │   ├── overview.ts    assembles the overview payload
│   │   ├── registry.ts    packument fetch / shaping, GitHub tag lists
│   │   ├── pnpm-tuning.ts appends pnpm's timeout / retry settings to pnpm-workspace.yaml
│   │   ├── links.ts       repairs the profile's local links before a batch: manifest spec, lockfile, node_modules junction
│   │   ├── install.ts     one install step plus enabled-state restore
│   │   ├── bundle.ts      bundle metadata (source kind, i18n fields, icons)
│   │   ├── repo.ts        repository URL normalisation
│   │   ├── version.ts     semver comparison, release links
│   │   ├── http.ts        loopback guard, JSON read/write
│   │   └── manager.ts     the minimal host pluginManager type contract
│   └── client/           browser side (modules, bundled into one file)
│       ├── index.ts      createPlugin(require): slot registration entry
│       ├── components/   Tab / PluginRow / VersionLine / JobPanel / SourceDialog
│       ├── copy.ts       zh / en strings
│       ├── styles.ts     scoped CSS
│       ├── hooks.ts      locale subscription, overview fetching
│       ├── api.ts        fetch wrappers, job polling
│       ├── format.ts     versions / dates / external links
│       ├── env.ts        minimal window typings
│       └── types.ts      payload types
├── lib/                  build output (**committed**, see AGENTS.md §13, "lib/ is committed")
│   ├── index.js          host entry (tsc output)
│   ├── host/*.js         host modules plus .d.ts
│   └── client.js         the browser bundle, wrapped in __ModuleLoader__
├── scripts/build.mjs     build: tsc for the host, esbuild for the client (--watch = dev)
├── scripts/verify-pack.mjs            checks what the tarball would ship
├── scripts/verify-build-committed.mjs checks lib/ matches src/ and is committed
├── test/                 node:test unit tests (.ts, stripped natively by Node 24)
├── locale/               (reserved) language files
├── assets/icon.svg       icon
├── cordis.patch.yml      bundle registration
└── package.json
```

The browser half is split into `.ts` modules, but esbuild bundles it back into a
single `lib/client.js` wrapped in `window.__ModuleLoader__.load({ id, factory(require) { … } })`.
At runtime it can only `require` modules the host provides (`react`), not its own
siblings, so the split happens in the sources only.

## Development

Dependencies are managed with pnpm (`packageManager` is pinned in `package.json`,
and CI uses pnpm too):

```bash
pnpm install       # dependencies only — no build (see below)
pnpm run dev       # watch src/, rebuild the host and the client on save
pnpm run build     # tsc for the host + esbuild for the client → lib/
pnpm run typecheck # tsc over src and test
pnpm test          # node:test unit tests (.ts runs directly)
pnpm run check     # all of the above, plus the pack check and the build-committed check
```

`lib/` is **committed**, not build litter: the DSH Store reviews a fixed commit and
will not run `prepare` to fill in missing runtime files. So `pnpm install` no longer
builds (install-time scripts are an automatic rejection in that review) and the build
hangs off `prepack`; after editing `src/` you must `pnpm run build` and commit `lib/`
with it, which `pnpm run check` verifies. See [AGENTS.md](./AGENTS.md) §13, "`lib/` is
committed, not build litter".

The host half lives in `src/index.ts` (a `webServer` prefix route at
`/api/plugin-upgrader`), the browser half in `src/client/index.ts` (registering the
`plugins.tab` slot).

The user settings are `registry` (the source in use, empty for "follow pnpm"),
`customRegistries` (the sources the user added) and `pnpmTuning` (whether a batch may
tighten pnpm's retry settings first, on by default), all declared in
`src/host/config.ts`. All three are marked `.volatile()`, which is what makes the host's
settings service expose a form for them and what lets a write reach the running plugin
without a DSH restart. The browser reads and writes them through the `configForms` client
service (`src/client/registry.ts`); a host without that service still renders the tab,
with the source shown but not editable. The two built-in sources are constants, never
entries in `customRegistries` — that is why no click can edit or delete them.

`pnpm run dev` runs two watchers side by side: `tsc --watch` owns `lib/index.js`
and `lib/host/**`, esbuild owns `lib/client.js`, so neither overwrites the other.
esbuild only strips types, it does not check them — run `pnpm run typecheck` after
editing the browser half.

Either way the profile's `link:` points at this directory but loads `lib/`, not
`src/`, so the build has to run and the rebuilt `lib/` has to be committed with it.
`pnpm run dev` keeps the output current, but the plugin itself does **not**
hot-reload — reload it without restarting the app by calling
`pluginManager.setBundleEnabled(name, false)` and then
`setBundleEnabled(name, true)`.

## License

[MITNC-1.0 (MIT + NO CLAUDE)](./LICENSE)
