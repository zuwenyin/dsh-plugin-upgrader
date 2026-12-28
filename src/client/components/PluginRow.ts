/**
 * One installed plugin.
 *
 * The row is the whole interaction surface: the checkbox feeds the batch
 * selection, the history disclosure holds every published version, and the
 * buttons that mutate the profile are disabled while any batch is running so
 * two writers can never race on the same profile.
 *
 * @module dsh-plugin-upgrader/client/components/PluginRow
 */
import { getH, getReact } from '../env.ts'
import { openExternal, versionNoteOf } from '../format.ts'
import type { OverviewRow, RowActions, T } from '../types.ts'
import { VersionLine } from './VersionLine.ts'

/** Props of {@link PluginRow}. */
export interface PluginRowProps extends RowActions {
  row: OverviewRow
  t: T
}

/**
 * Render one plugin row.
 *
 * @param props - the row and its actions.
 * @returns the element.
 */
export function PluginRow(props: PluginRowProps): unknown {
  const h = getH()
  const React = getReact()
  const { row, t, busy, picked, onToggle, onUpgrade, onSwitch, onApprove, onOpenPage } = props
  const { self, onInstallSelf } = props
  const { onRetryHistory, onToggleEnabled } = props
  const [open, setOpen] = React.useState(false)
  const versions = Array.isArray(row.versions) ? row.versions : []
  const hasHistory = versions.length > 0
  /**
   * The upgrader cannot replace itself through the batch job, and must not try:
   * that job starts a version change with `removeBundle`, which unloads this very
   * code, so the install that follows would never run. The page's own install
   * flow belongs to its manager, so the row offers that instead.
   */
  const selfUpdate = self === true && row.latest !== undefined && row.latest !== row.version
  /**
   * Whether this row can be checked.
   *
   * Two different reasons now: it has a newer version, or it can be uninstalled.
   * The checkbox itself stays one control — a row that is neither cannot be
   * acted on at all — and the selection bar offers the two actions separately,
   * each with its own count, so a pick that only one of them can use is visible
   * as a smaller number instead of a silently ignored one.
   */
  const selectable = (row.upgradable === true || row.removable === true) && self !== true
  const status = row.error !== undefined && row.error !== null ? 'err' : row.upgradable ? 'new' : 'idle'
  /**
   * Why this row has no version list, when the host knows.
   *
   * The history button used to be the only thing that mentioned a version
   * problem, and it was simply not rendered — so a registry timeout and a
   * package with genuinely no published history looked identical: a row with no
   * history button and no explanation. A lookup that failed is worth a retry, so
   * it is shown as its own line rather than folded into the description.
   */
  const failure = row.versionError !== undefined && row.versionError !== '' ? row.versionError : undefined
  const retriable = failure !== undefined && /unreachable|timeout|registry \d|github/i.test(failure)
  /*
   * The host reports a handful of version problems as fixed English sentences,
   * because the client is not the only reader of `versionError` and the strings
   * are part of what it reports. They still have to reach a Chinese reader in
   * Chinese, so `versionNoteOf` translates the known ones and passes anything
   * unrecognised (a registry error, a network failure) through exactly as it
   * arrived — that text is often the only clue, and paraphrasing it would hide
   * it.
   */
  const versionNote = versionNoteOf(failure, t)
  const pendingBuilds = Array.isArray(row.pendingBuilds) ? row.pendingBuilds : []
  /**
   * The version the upgrade button would actually install.
   *
   * `latest` is not always installable — the host refuses a release whose
   * `engines.dsh` the runtime does not satisfy — and in that case the row used
   * to lose its button entirely and show only an explanation. `recommended` is
   * the newest release that does pass, so the button keeps working and says
   * which version it means, because it is not the newest one.
   */
  const target = row.recommended ?? row.latest
  const readOnlyReason = row.readOnlyReason
  const hasError = row.error !== undefined && row.error !== null
  /**
   * Mirrors the official Installed page's switch lock: a row the profile patch
   * cannot address is locked either way, and a bundle that fails to read cannot
   * be switched on — though an enabled one can still be switched off.
   */
  const toggleLocked = readOnlyReason !== undefined || (row.enabled === false && hasError)
  const toggleTitle =
    readOnlyReason !== undefined
      ? readOnlyReason === 'management-required'
        ? t('toggleReadOnlyManagement')
        : readOnlyReason === 'unaddressable'
          ? t('toggleReadOnlyUnaddressable')
          : readOnlyReason
      : row.enabled === false && hasError
        ? t('toggleEnableHasError')
        : row.enabled === false
          ? t('enableToggleHint')
          : t('disableToggleHint')

  return h(
    'div',
    { className: `dsh-pu-row${open ? ' is-open' : ''}${picked ? ' is-picked' : ''}` },
    h(
      'div',
      { className: 'dsh-pu-row-main' },
      h(
        'span',
        {
          className: `dsh-pu-check${picked ? ' is-on' : ''}${busy || !selectable ? ' is-off' : ''}`,
          role: 'checkbox',
          'aria-checked': picked === true ? 'true' : 'false',
          'aria-disabled': busy || !selectable ? 'true' : undefined,
          'aria-label': `${t('selectRow')}: ${row.name}`,
          tabIndex: busy || !selectable ? undefined : 0,
          title: selectable ? t('selectRow') : undefined,
          onClick: busy || !selectable ? undefined : () => onToggle(row.name),
          onKeyDown: (event: KeyboardEvent) => {
            if (busy || !selectable) return
            if (event.key !== ' ' && event.key !== 'Enter') return
            event.preventDefault()
            onToggle(row.name)
          },
        },
        h('span', { className: 'dsh-pu-tick', 'aria-hidden': 'true' }),
      ),
      h('span', { className: `dsh-pu-dot${status === 'idle' ? '' : status === 'new' ? ' is-new' : ' is-err'}` }),
      h(
        'div',
        { className: 'dsh-pu-id' },
        h(
          'div',
          { className: 'dsh-pu-name' },
          h('span', { title: row.name }, row.title === row.name ? row.name : `${row.title} · ${row.name}`),
          row.enabled === false ? h('span', { className: 'dsh-pu-tag' }, t('offTag')) : null,
          row.upgradable ? h('span', { className: 'dsh-pu-tag is-new' }, t('upgradable')) : null,
        ),
        h(
          'div',
          { className: 'dsh-pu-desc' },
          row.description !== undefined && row.description !== '' ? row.description : versionNote ?? row.name,
        ),
        /*
         * A mirror that is behind looks exactly like an up-to-date package: the
         * newer release is simply absent from the document the tab reads. Name
         * it, because choosing that version would fail inside pnpm with
         * ERR_PNPM_NO_MATCHING_VERSION and take the whole batch with it.
         */
        Array.isArray(row.mirrorMissing) && row.mirrorMissing.length > 0
          ? h(
              'div',
              {
                className: 'dsh-pu-note is-err',
                title: `${t('mirrorBehind')} ${row.mirrorMissing.join(', ')}`,
              },
              `${t('mirrorBehind')}: ${row.mirrorMissing.slice(0, 3).join(', ')}${
                row.mirrorMissing.length > 3 ? ' …' : ''
              }`,
            )
          : null,
        /*
         * The newest release refuses to run on this DSH version. The row's
         * upgrade button points at `latest`, so it is no longer an upgrade:
         * naming the requirement is the only thing that turns "nothing happens"
         * into something the person can act on.
         */
        row.blocked !== undefined
          ? h(
              'div',
              {
                className: 'dsh-pu-note is-err',
                title: t('incompatibleLatest', row.blocked.version, row.blocked.requires),
              },
              t('incompatibleLatest', row.blocked.version, row.blocked.requires),
            )
          : null,
        /*
         * `blocked` talks about the newest release; this one is about what is on
         * disk right now. When the installed version itself is incompatible the
         * plugin is already not running, and no amount of "upgrade later" helps
         * — so it is stated separately rather than folded into the note above.
         */
        row.installedIncompatible !== undefined
          ? h(
              'div',
              {
                className: 'dsh-pu-note is-err',
                title: t('installedIncompatible', row.version ?? t('unknownVersion'), row.installedIncompatible.requires),
              },
              t('installedIncompatible', row.version ?? t('unknownVersion'), row.installedIncompatible.requires),
            )
          : null,
        /*
         * A working button that silently installs something other than `latest`
         * would be worse than no button, so the row says which version it means.
         */
        row.upgradable && target !== undefined && target !== row.latest
          ? h(
              'div',
              { className: 'dsh-pu-note', title: t('recommendedHint', target) },
              t('recommendedHint', target),
            )
          : null,
        failure !== undefined && retriable
          ? h(
              'div',
              { className: 'dsh-pu-note is-err', title: failure },
              `${t('historyFailed')}: ${failure}`,
              typeof onRetryHistory === 'function'
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-pu-btn is-ghost is-tiny',
                      disabled: busy,
                      onClick: onRetryHistory,
                    },
                    t('retry'),
                  )
                : null,
            )
          : null,
      ),
      h(
        'div',
        { className: 'dsh-pu-vers' },
        h('b', null, row.version ?? t('unknownVersion')),
        row.upgradable && target !== undefined ? h('i', null, '→') : null,
        row.upgradable && target !== undefined ? h('b', null, target) : null,
      ),
      h(
        'div',
        { className: 'dsh-pu-row-actions' },
        typeof onToggleEnabled === 'function' && row.installed !== false
          ? h(
              'button',
              {
                type: 'button',
                role: 'switch',
                'aria-checked': row.enabled !== false,
                'aria-label': `${row.enabled === false ? t('enablePlugin') : t('disablePlugin')}: ${row.name}`,
                className: 'dsh-pu-switch',
                disabled: busy || toggleLocked,
                title: toggleTitle,
                onClick: () => {
                  if (busy || toggleLocked) return
                  onToggleEnabled(row, row.enabled === false)
                },
              },
              h('span', { className: 'dsh-pu-switch-thumb' }),
            )
          : null,
        row.upgradable && target !== undefined
          ? h(
              'button',
              {
                type: 'button',
                className: 'dsh-pu-btn is-primary is-tiny',
                disabled: busy,
                title: target === row.latest ? t('upgrade') : t('recommendedHint', target),
                onClick: () => onUpgrade(row),
              },
              target === row.latest ? t('upgrade') : t('upgradeTo', target),
            )
          : selfUpdate && typeof onInstallSelf === 'function'
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-pu-btn is-primary is-tiny',
                  disabled: busy,
                  title: `${t('selfUpdateHint')} →${row.latest}`,
                  onClick: () => onInstallSelf(row, row.latest as string),
                },
                t('selfUpdate'),
              )
            : null,
        typeof row.repoUrl === 'string'
          ? h(
              'button',
              {
                type: 'button',
                className: 'dsh-pu-btn is-tiny',
                title: `${t('github')} →${row.repoUrl}`,
                onClick: () => openExternal(row.repoUrl),
              },
              'GH',
            )
          : null,
        hasHistory
          ? h(
              'button',
              {
                type: 'button',
                className: 'dsh-pu-btn is-tiny',
                onClick: () => setOpen((value) => !value),
                'aria-expanded': open,
              },
              open ? t('hideHistory') : `${t('history')} (${versions.length})`,
            )
          : null,
        typeof onOpenPage === 'function'
          ? h(
              'button',
              {
                type: 'button',
                className: 'dsh-pu-btn is-ghost is-tiny',
                title: t('openPage'),
                onClick: () => onOpenPage(row.name),
              },
              '→',
            )
          : null,
      ),
    ),
    pendingBuilds.length > 0
      ? h(
          'div',
          { className: 'dsh-pu-hist' },
          h(
            'div',
            { className: 'dsh-pu-banner is-warn' },
            /*
             * Named, not counted. `dsh-xdpool@2.6.4` is the difference between
             * "something here wants a decision" and knowing which decision —
             * and the key is exactly what the manager wrote and what the retry
             * has to approve, so it is also the thing to paste into an issue.
             */
            h('span', { className: 'dsh-pu-mono' }, pendingBuilds.join(', ')),
            h('span', { className: 'dsh-pu-grow' }, t('buildBlocked')),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-pu-btn is-primary is-tiny',
                disabled: busy,
                onClick: () => onApprove(row),
              },
              t('approve'),
            ),
          ),
        )
      : null,
    open
      ? h(
          'div',
          { className: 'dsh-pu-hist' },
          h(
            'div',
            { className: 'dsh-pu-hist-head' },
            h('span', null, t('versions', row.totalVersions ?? versions.length)),
            typeof row.totalVersions === 'number' && row.totalVersions > versions.length
              ? h('span', { className: 'dsh-pu-dim' }, t('showingNewest', versions.length))
              : null,
            h('span', { className: 'dsh-pu-mono' }, row.name),
          ),
          h(
            'div',
            { className: 'dsh-pu-hist-list' },
            versions.map((version) => h(VersionLine, { key: version.version, row, version, t, busy, onSwitch })),
          ),
        )
      : null,
  )
}
