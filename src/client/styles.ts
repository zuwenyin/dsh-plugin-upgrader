/**
 * The tab's stylesheet.
 *
 * The Plugins page has no styling hook for third-party tabs, so the tab ships
 * its own sheet and scopes every rule to the `dsh-pu` prefix. Colours come from
 * the host's design tokens, so the tab follows the active theme instead of
 * hard-coding one.
 *
 * Dialog surfaces carry a skin fallback. A wallpaper skin may repaint
 * `--dsw-alias-bg-layer-1..3` as `color-mix(… <page-fill>%, transparent)`, and a
 * wallpaper opacity of 0 makes those surfaces fully transparent — the dialog then
 * floats unreadable over the page behind it. The `--dsh-pu-surface-*` pair below
 * prefers the skin's own pre-wash opaque source (`…-layer-src-N`, published only
 * while such a skin is active) and falls back to the plain layer token, so
 * without a skin every surface paints exactly as before, and with one it paints
 * opaque. The fill percentage is the skin's own dialog-opacity channel, which that
 * skin floors at 92%.
 *
 * @module dsh-plugin-upgrader/client/styles
 */

/** The style element's key, so React replaces one node instead of stacking them. */
export const STYLE_ID = 'dsh-plugin-upgrader-style'

/** Every rule the tab uses. */
export const CSS = `
.dsh-pu {
  --dsh-pu-surface-1: var(--dsh-dream-skin-layer-src-1, var(--dsw-alias-bg-layer-1));
  --dsh-pu-surface-2: var(--dsh-dream-skin-layer-src-2, var(--dsw-alias-bg-layer-2));
  --dsh-pu-surface-3: var(--dsh-dream-skin-layer-src-3, var(--dsw-alias-bg-layer-3));
  --dsh-pu-surface-fill: var(--dsh-dream-skin-modal-fill, 100%);
  display: flex; flex-direction: column; gap: 14px; padding: 4px 2px 24px; color: var(--dsw-alias-label-primary);
}
.dsh-pu-head { display: flex; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.dsh-pu-head-main { display: flex; flex-direction: column; gap: 4px; min-width: 220px; flex: 1; }
.dsh-pu-title { font-size: 15px; font-weight: 600; letter-spacing: .01em; }
.dsh-pu-sub { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsh-pu-stats { display: flex; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); align-items: center; flex-wrap: wrap; }
.dsh-pu-stat { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); border: 1px solid var(--dsw-alias-border-l1); }
.dsh-pu-stat b { color: var(--dsw-alias-label-primary); font-weight: 600; }
.dsh-pu-stat.is-warn b { color: var(--dsw-alias-brand-primary); }
.dsh-pu-stat.is-err b { color: var(--dsw-alias-label-danger, #d33); }
.dsh-pu-stat.is-action { font-family: inherit; font-size: 12px; cursor: pointer; }
.dsh-pu-stat.is-action:hover { border-color: var(--dsw-alias-label-danger, #d33); }
.dsh-pu-stat.is-action.is-on { background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); border-color: var(--dsw-alias-label-danger, #d33); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-label-danger, #d33) 18%, transparent); }
.dsh-pu-mono.is-warn { color: var(--dsw-alias-brand-primary); }
.dsh-pu-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dsh-pu-btn { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12px; font-weight: 500; cursor: pointer; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-1); background: color-mix(in srgb, var(--dsh-pu-surface-1) var(--dsh-pu-surface-fill), transparent); color: var(--dsw-alias-label-primary); transition: background .15s ease, border-color .15s ease, opacity .15s ease; font-family: inherit; }
.dsh-pu-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l2); }
.dsh-pu-btn:disabled { opacity: .5; cursor: default; }
.dsh-pu-btn.is-primary { background: var(--dsw-alias-button-primary-fill); border-color: transparent; color: var(--dsw-alias-label-primary-inverted, #fff); }
.dsh-pu-btn.is-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.dsh-pu-btn.is-ghost { background: transparent; border-color: transparent; color: var(--dsw-alias-label-secondary); padding: 0 8px; }
.dsh-pu-btn.is-ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsh-pu-btn.is-tiny { height: 24px; padding: 0 9px; font-size: 11px; border-radius: 6px; }
.dsh-pu-btn.is-danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.dsh-pu-btn.is-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); border-color: var(--dsw-alias-state-error-primary); }
.dsh-pu-search { display: flex; align-items: center; gap: 8px; }
.dsh-pu-search input { height: 30px; width: 220px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-1); background: color-mix(in srgb, var(--dsh-pu-surface-1) var(--dsh-pu-surface-fill), transparent); color: var(--dsw-alias-label-primary); padding: 0 10px; font-size: 12px; font-family: inherit; outline: none; }
.dsh-pu-search input:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); }
.dsh-pu-list { display: flex; flex-direction: column; gap: 8px; }
.dsh-pu-row { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsh-pu-surface-1); background: color-mix(in srgb, var(--dsh-pu-surface-1) var(--dsh-pu-surface-fill), transparent); overflow: hidden; transition: border-color .15s ease; }
.dsh-pu-row:hover { border-color: var(--dsw-alias-border-l2); }
.dsh-pu-row.is-open { border-color: var(--dsw-alias-border-l2); }
.dsh-pu-row.is-picked { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, transparent); }
.dsh-pu-row-main { display: flex; align-items: center; gap: 12px; padding: 10px 12px; }
.dsh-pu-check { display: flex; align-items: center; justify-content: center; width: 16px; height: 16px; flex: none; cursor: pointer; border-radius: 4px; outline: none; }
.dsh-pu-check .dsh-pu-tick { width: 14px; height: 14px; border-radius: 4px; border: 1px solid var(--dsw-alias-border-l3); background: var(--dsh-pu-surface-1); background: color-mix(in srgb, var(--dsh-pu-surface-1) var(--dsh-pu-surface-fill), transparent); box-sizing: border-box; position: relative; transition: background .12s ease, border-color .12s ease; }
.dsh-pu-check.is-on .dsh-pu-tick { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.dsh-pu-check.is-on .dsh-pu-tick::after { content: ''; position: absolute; left: 4px; top: 1px; width: 4px; height: 7px; border: solid var(--dsw-alias-label-primary-inverted, #fff); border-width: 0 2px 2px 0; transform: rotate(45deg); }
.dsh-pu-check.is-off { cursor: default; }
.dsh-pu-check.is-off .dsh-pu-tick { opacity: .45; }
.dsh-pu-check:not(.is-off):hover .dsh-pu-tick { border-color: var(--dsw-alias-brand-primary); }
.dsh-pu-check:not(.is-off):focus-visible .dsh-pu-tick { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent); }
.dsh-pu-selbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--dsw-alias-label-secondary); padding: 7px 10px; border-radius: 8px; border: 1px dashed var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); }
.dsh-pu-selbar.is-active { border-style: solid; border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary); }
.dsh-pu-selbar .dsh-pu-grow { flex: 1; min-width: 0; }
.dsh-pu-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--dsw-alias-label-dimmed); }
.dsh-pu-dot.is-new { background: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); }
.dsh-pu-dot.is-err { background: var(--dsw-alias-state-error-primary); }
.dsh-pu-id { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.dsh-pu-name { font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 8px; min-width: 0; }
.dsh-pu-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-pu-desc { font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-pu-note { font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-pu-note.is-err { color: var(--dsw-alias-state-error-primary); }
.dsh-pu-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dsh-pu-reg { position: relative; display: inline-flex; align-items: center; gap: 6px; }
.dsh-pu-reg-btn { max-width: 360px; }
.dsh-pu-reg-btn.is-open { border-color: var(--dsw-alias-brand-primary); }
.dsh-pu-reg-label { color: var(--dsw-alias-label-secondary); flex: none; }
.dsh-pu-reg-value { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 250px; }
.dsh-pu-reg-caret { color: var(--dsw-alias-label-tertiary); font-size: 9px; flex: none; }
.dsh-pu-reg-panel { position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; min-width: 320px; max-width: 420px; display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-1); background: color-mix(in srgb, var(--dsh-pu-surface-1) var(--dsh-pu-surface-fill), transparent); box-shadow: 0 12px 28px rgba(0, 0, 0, .18); }
.dsh-pu-reg-item { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 6px 8px; border-radius: 6px; border: 0; background: none; color: var(--dsw-alias-label-primary); cursor: pointer; text-align: left; font-family: inherit; font-size: 11px; }
.dsh-pu-reg-item:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-pu-reg-item:disabled { opacity: .55; cursor: default; }
.dsh-pu-reg-item.is-active { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.dsh-pu-reg-item small { color: var(--dsw-alias-label-tertiary); font-size: 10px; }
.dsh-pu-reg-custom { display: flex; gap: 6px; align-items: center; padding: 6px 4px 2px; border-top: 1px dashed var(--dsw-alias-border-l1); margin-top: 4px; }
.dsh-pu-reg-custom input { flex: 1; min-width: 0; height: 26px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); color: var(--dsw-alias-label-primary); padding: 0 8px; font-size: 11px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; outline: none; }
.dsh-pu-reg-custom input:focus { border-color: var(--dsw-alias-brand-primary); }
.dsh-pu-reg-problem { font-size: 10.5px; color: var(--dsw-alias-state-error-primary); padding: 4px 4px 2px; }
.dsh-pu-modal { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 24px; }
.dsh-pu-modal-backdrop { position: absolute; inset: 0; background: rgba(0, 0, 0, .38); }
.dsh-pu-modal-body { position: relative; display: flex; flex-direction: column; gap: 8px; width: min(560px, 100%); max-height: min(640px, 100%); overflow: auto; padding: 16px; border-radius: 14px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-1); background: color-mix(in srgb, var(--dsh-pu-surface-1) var(--dsh-pu-surface-fill), transparent); box-shadow: 0 24px 64px rgba(0, 0, 0, .28); }
.dsh-pu-modal-head { display: flex; align-items: center; gap: 10px; }
.dsh-pu-modal-title { font-size: 14px; font-weight: 600; flex: 1; min-width: 0; }
.dsh-pu-modal-sub { margin: 0; font-size: 11px; color: var(--dsw-alias-label-tertiary); line-height: 1.5; }
.dsh-pu-src-group { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); padding-top: 6px; }
.dsh-pu-src-list { display: flex; flex-direction: column; gap: 6px; }
.dsh-pu-src-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); }
.dsh-pu-src-row.is-active { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsh-pu-surface-2)); }
.dsh-pu-src-row.is-editing { flex-direction: column; align-items: stretch; }
.dsh-pu-src-id { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
.dsh-pu-src-url { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
.dsh-pu-src-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-pu-src-actions { display: flex; align-items: center; gap: 4px; flex: none; flex-wrap: wrap; }
.dsh-pu-src-verdict { flex-basis: 100%; display: flex; align-items: center; gap: 6px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dsh-pu-src-verdict.is-ok { color: var(--dsw-alias-state-success-primary); }
.dsh-pu-src-verdict.is-err { color: var(--dsw-alias-state-error-primary); }
.dsh-pu-src-input { flex: 1; min-width: 0; height: 28px; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-1); background: color-mix(in srgb, var(--dsh-pu-surface-1) var(--dsh-pu-surface-fill), transparent); color: var(--dsw-alias-label-primary); padding: 0 9px; font-size: 11px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; outline: none; }
.dsh-pu-src-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dsh-pu-src-add { display: flex; align-items: center; gap: 6px; padding-top: 4px; }
.dsh-pu-src-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 8px; border-top: 1px dashed var(--dsw-alias-border-l1); }
.dsh-pu-src-foot .dsh-pu-hint { flex: 1; min-width: 160px; }
.dsh-pu-rm-list { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 9px; border: 1px dashed var(--dsw-alias-border-l1); max-height: 220px; overflow: auto; }
.dsh-pu-rm-head { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dsh-pu-rm-name { font-size: 12px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-pu-tag { font-size: 10px; line-height: 1; padding: 3px 6px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-weight: 500; white-space: nowrap; }
.dsh-pu-tag.is-new { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); }
.dsh-pu-tag.is-err { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.dsh-pu-tag.is-foreign { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }
.dsh-pu-vers { display: flex; align-items: center; gap: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); flex: none; }
.dsh-pu-vers b { color: var(--dsw-alias-label-primary); font-weight: 600; }
.dsh-pu-vers i { font-style: normal; color: var(--dsw-alias-label-tertiary); }
.dsh-pu-row-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.dsh-pu-switch { box-sizing: border-box; position: relative; flex: 0 0 auto; width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.4)); cursor: pointer; transition: background-color 120ms ease; }
.dsh-pu-switch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); }
.dsh-pu-switch:disabled { cursor: default; opacity: 0.5; }
.dsh-pu-switch:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary))); outline-offset: 2px; }
.dsh-pu-switch-thumb { display: block; width: 16px; height: 16px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-switch-thumb, #ffffff); transition: transform 120ms ease; }
.dsh-pu-switch[aria-checked='true'] .dsh-pu-switch-thumb { background: var(--dsw-alias-label-primary-foreground, #ffffff); transform: translateX(16px); }
.dsh-pu-hist { border-top: 1px dashed var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); padding: 8px 12px 10px; }
.dsh-pu-hist-head { display: flex; align-items: center; gap: 8px; justify-content: flex-start; font-size: 11px; color: var(--dsw-alias-label-secondary); padding-bottom: 6px; }
.dsh-pu-hist-head .dsh-pu-mono { margin-left: auto; }
.dsh-pu-dim { color: var(--dsw-alias-label-tertiary); }
.dsh-pu-hist-list { display: flex; flex-direction: column; max-height: 260px; overflow: auto; }
.dsh-pu-hist-row { display: flex; align-items: center; gap: 10px; padding: 5px 6px; border-radius: 6px; font-size: 11px; }
.dsh-pu-hist-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-pu-hist-row.is-current { background: var(--dsw-alias-interactive-bg-hover); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.dsh-pu-hist-row.is-foreign .dsh-pu-mono, .dsh-pu-hist-row.is-foreign time { opacity: .6; }
.dsh-pu-hist-row .dsh-pu-mono { flex: none; min-width: 108px; color: var(--dsw-alias-label-primary); }
.dsh-pu-link { display: inline-flex; align-items: center; gap: 4px; border: 0; padding: 0; margin: 0; background: none; cursor: pointer; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-link); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--dsw-alias-link) 40%, transparent); text-underline-offset: 2px; }
.dsh-pu-link:hover { color: var(--dsw-alias-brand-primary); text-decoration-color: currentColor; }
.dsh-pu-link:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 3px; }
.dsh-pu-hist-row time { color: var(--dsw-alias-label-tertiary); flex: none; min-width: 84px; }
.dsh-pu-hist-row .dsh-pu-note { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-state-warn-primary); }
.dsh-pu-empty { border: 1px dashed var(--dsw-alias-border-l1); border-radius: 10px; padding: 28px 16px; text-align: center; font-size: 12px; color: var(--dsw-alias-label-secondary); display: flex; flex-direction: column; gap: 6px; }
.dsh-pu-empty small { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.dsh-pu-job { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
.dsh-pu-job-head { display: flex; align-items: center; gap: 10px; font-size: 12px; }
.dsh-pu-job-head .dsh-pu-grow { flex: 1; min-width: 0; }
.dsh-pu-bar { height: 4px; border-radius: 999px; background: var(--dsh-pu-surface-3); background: color-mix(in srgb, var(--dsh-pu-surface-3) var(--dsh-pu-surface-fill), transparent); overflow: hidden; }
.dsh-pu-bar-inner { height: 100%; border-radius: 999px; background: var(--dsw-alias-brand-primary); transition: width .25s ease; }
.dsh-pu-bar-inner.is-busy { width: 40%; transition: none; animation: dsh-pu-indeterminate 1.4s ease-in-out infinite; }
@keyframes dsh-pu-indeterminate { 0% { transform: translateX(-100%); } 100% { transform: translateX(250%); } }
.dsh-pu-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dsh-pu-hint.is-err { color: var(--dsw-alias-state-error-primary); }
.dsh-pu-activity { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-pu-log { max-height: 160px; overflow: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; word-break: break-word; border-top: 1px dashed var(--dsw-alias-border-l1); padding-top: 8px; margin: 0; }
.dsh-pu-banner { display: flex; align-items: center; gap: 8px; font-size: 11.5px; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); color: var(--dsw-alias-label-secondary); }
.dsh-pu-banner.is-warn { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }
.dsh-pu-banner.is-err { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.dsh-pu-foot { display: flex; align-items: center; gap: 10px; font-size: 11px; color: var(--dsw-alias-label-tertiary); flex-wrap: wrap; }
.dsh-pu-cmdbox { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.dsh-pu-cmd { display: block; width: 100%; box-sizing: border-box; margin: 0; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsh-pu-surface-2); background: color-mix(in srgb, var(--dsh-pu-surface-2) var(--dsh-pu-surface-fill), transparent); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.5; white-space: pre-wrap; word-break: break-all; user-select: all; }
.dsh-pu-spin { width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary); animation: dsh-pu-spin .8s linear infinite; flex: none; }
@keyframes dsh-pu-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .dsh-pu-spin { animation-duration: 2.4s; } .dsh-pu-bar-inner.is-busy { animation-duration: 3s; } }
`
