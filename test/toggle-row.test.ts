/**
 * The row's 启用 / 禁用 button, rendered through a recording `createElement`.
 *
 * Pins what the user actually sees and clicks: which label is offered for an
 * enabled vs disabled plugin, what a click passes to `onToggleEnabled`, and
 * which rows have a locked switch with a reason rather than a dead button.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { installReact } from '../src/client/env.ts'
import { PluginRow } from '../src/client/components/PluginRow.ts'
import { ZH, EN } from '../src/client/copy.ts'
import type { OverviewRow } from '../src/client/types.ts'

/** A recording element: the plain tree `h(type, props, ...children)` builds. */
interface Node {
  type: unknown
  props: Record<string, unknown> & { children: unknown[] }
}

function walk(node: unknown, visit: (node: Node) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  if (node === null || typeof node !== 'object') return
  const candidate = node as Partial<Node>
  if (candidate.props !== undefined && typeof candidate.props === 'object') {
    visit(candidate as Node)
    for (const child of candidate.props.children) walk(child, visit)
  }
}

function renderRow(over: Partial<OverviewRow> = {}, actions: {
  busy?: boolean
  onToggleEnabled?: (row: OverviewRow, enabled: boolean) => void
} = {}): Node[] {
  installReact({
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children } }) as Node,
    useState: <S,>(initial: S | (() => S)): [S, (next: S | ((current: S) => S)) => void] => [
      typeof initial === 'function' ? (initial as () => S)() : initial,
      () => {},
    ],
    useEffect: () => {},
    useMemo: <T,>(factory: () => T) => factory(),
    useCallback: <T extends (...args: never[]) => unknown>(callback: T) => callback,
    useRef: <T,>(initial: T) => ({ current: initial }),
  })
  const row: OverviewRow = {
    name: 'demo-plugin',
    version: '1.0.0',
    official: false,
    availability: 'profile',
    installed: true,
    enabled: true,
    removable: true,
    managed: true,
    kind: 'registry',
    title: 'Demo',
    error: null,
    upgradable: false,
    versions: [],
    tags: {},
    totalVersions: 0,
    ...over,
  }
  const t = (key: string): string => String((ZH as Record<string, unknown>)[key] ?? key)
  const nodes: Node[] = []
  const root = PluginRow({
    row,
    t,
    busy: actions.busy ?? false,
    picked: false,
    onToggle: () => {},
    onUpgrade: () => {},
    onSwitch: () => {},
    onApprove: () => {},
    onToggleEnabled: actions.onToggleEnabled ?? (() => {}),
  }) as Node
  walk(root, (node) => nodes.push(node))
  return nodes
}

function toggleButton(nodes: Node[]): Node {
  const found = nodes.find((node) => node.type === 'button' && node.props.role === 'switch')
  assert.ok(found !== undefined, 'the row must render a role="switch" toggle')
  assertSliderAppearance(found)
  return found as Node
}

function assertSliderAppearance(button: Node): void {
  assert.equal(button.props.type, 'button')
  assert.equal(button.props.role, 'switch')
  assert.equal(button.props.className, 'dsh-pu-switch')
  assert.ok(Array.isArray(button.props.children) && button.props.children.length === 1, 'a slider holds only its thumb')
  const thumb = button.props.children[0] as Node
  assert.equal(thumb.type, 'span')
  assert.equal(thumb.props.className, 'dsh-pu-switch-thumb')
}

test('an enabled row offers 停用插件 and passes enabled = false on click', () => {
  const seen: [string, boolean][] = []
  const nodes = renderRow(
    { enabled: true },
    { onToggleEnabled: (row, enabled) => seen.push([row.name, enabled]) },
  )

  const button = toggleButton(nodes)
  assert.ok(String(button.props['aria-label']).startsWith(ZH.disablePlugin as string))
  assert.equal(button.props.role, 'switch')
  assert.equal(button.props['aria-checked'], true)
  assert.ok(!button.props.disabled, 'an enabled plugin can be disabled')
  ;(button.props.onClick as () => void)()
  assert.deepEqual(seen, [['demo-plugin', false]])
  assert.ok(nodes.some((node) => node.props.children.includes(ZH.offTag) === false))
})

test('a disabled row offers 启用插件, shows the localized off tag, and passes enabled = true', () => {
  const seen: [string, boolean][] = []
  const nodes = renderRow(
    { enabled: false },
    { onToggleEnabled: (row, enabled) => seen.push([row.name, enabled]) },
  )

  const button = toggleButton(nodes)
  assert.ok(String(button.props['aria-label']).startsWith(ZH.enablePlugin as string))
  assert.equal(button.props['aria-checked'], false)
  assert.ok(!button.props.disabled, 'a disabled plugin can be enabled')
  ;(button.props.onClick as () => void)()
  assert.deepEqual(seen, [['demo-plugin', true]])
  assert.ok(
    nodes.some((node) => Array.isArray(node.props.children) && node.props.children.includes(ZH.offTag)),
    'the off tag goes through copy.ts rather than a hardcoded English string',
  )
})

test('readOnlyReason locks the switch in both directions and explains why', () => {
  for (const enabled of [true, false]) {
    let clicked = 0
    const nodes = renderRow(
      { enabled, readOnlyReason: 'management-required' },
      { onToggleEnabled: () => (clicked += 1) },
    )
    const button = toggleButton(nodes)
    assert.equal(button.props.disabled, true)
    assert.equal(button.props.title, ZH.toggleReadOnlyManagement)
    ;(button.props.onClick as () => void)()
    assert.equal(clicked, 0, 'a disabled button must not trigger a batch when invoked directly either')
  }
})

test('an enabled row with a read error can still be disabled; a disabled one cannot be enabled', () => {
  const enabledError = renderRow({ enabled: true, error: { code: 'row-missing' } })
  assert.ok(!toggleButton(enabledError).props.disabled, 'switching off is the way out of a broken plugin')

  const disabledError = renderRow({ enabled: false, error: { code: 'patch-invalid' } })
  const button = toggleButton(disabledError)
  assert.equal(button.props.disabled, true)
  assert.equal(button.props.title, ZH.toggleEnableHasError)
})

test('a running batch disables the switch button', () => {
  const button = toggleButton(renderRow({ enabled: true }, { busy: true }))
  assert.equal(button.props.disabled, true)
})

test('the English dictionary also names both actions', () => {
  assert.equal(EN.enablePlugin, 'Enable')
  assert.equal(EN.disablePlugin, 'Disable')
})
