/**
 * The enable / disable entry point, on its own.
 *
 * `toggleStep` makes one promise: the bundle's enablement is asked of the host's
 * `setBundleEnabled`, and nothing is ever installed or removed — not on success,
 * not on a refusal, not when the manager throws. A lock the official page
 * enforces (`readOnlyReason`, enabling a bundle that fails to read) is refused
 * before `setBundleEnabled` is even called, and `overridden` is reported as
 * saved-with-warning rather than as either failure or restart.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { apply } from '../src/index.ts'
import { toggleStep, validateStep } from '../src/host/install.ts'
import type { BundleInfo, ChangeResult, HostContext, PluginManager } from '../src/host/manager.ts'

/** One handler's answer: a result, or an error to reject with. */
type Plan = (call: number) => ChangeResult | Error

/** What a fake manager recorded while a toggle ran. */
interface Calls {
  install: string[]
  remove: string[]
  enable: { name: string; enabled: boolean }[]
}

function applied(over: Partial<ChangeResult> = {}): ChangeResult {
  return { changed: true, application: 'applied', stage: 'enable', target: 'pkg', ...over }
}

function refused(code: string, diagnostic?: string): ChangeResult {
  return {
    changed: false,
    application: 'failed',
    stage: 'enable',
    target: 'pkg',
    error: { code, ...(diagnostic === undefined ? {} : { diagnostic }) },
  }
}

function bundle(over: Partial<BundleInfo> = {}): BundleInfo {
  return {
    name: 'pkg',
    official: false,
    availability: 'profile',
    version: '1.0.0',
    enabled: true,
    installed: true,
    optional: false,
    removable: true,
    rows: [],
    overrides: [],
    ...over,
  }
}

function fakeManager(plan: {
  toggles?: Plan
  bundles?: BundleInfo[]
}): { manager: PluginManager; calls: Calls } {
  const calls: Calls = { install: [], remove: [], enable: [] }
  let count = 0
  const manager: PluginManager = {
    async listBundles() {
      return plan.bundles ?? [bundle()]
    },
    async registries() {
      return { registry: null, fallbackRegistries: [], resolved: null }
    },
    async installBundle(spec) {
      calls.install.push(spec)
      return applied({ stage: 'install' })
    },
    async removeBundle(name) {
      calls.remove.push(name)
      return applied({ stage: 'remove' })
    },
    async setBundleEnabled(name, enabled) {
      calls.enable.push({ name, enabled })
      const value = plan.toggles?.(count++) ?? applied({ enabled })
      if (value instanceof Error) throw value
      return value
    },
    async cancelInstall() {
      return { status: 'not-running' as const }
    },
  }
  return { manager, calls }
}

test('disabling a bundle only calls setBundleEnabled(name, false)', async () => {
  const { manager, calls } = fakeManager({})
  const logs: string[] = []

  const outcome = await toggleStep(manager, { name: 'pkg' }, false, (line) => logs.push(line))

  assert.equal(outcome.ok, true)
  assert.equal(outcome.application, 'applied')
  assert.equal(outcome.changed, true)
  assert.equal(outcome.stage, 'enable')
  assert.equal(outcome.version, '', 'a toggle step carries no version')
  assert.deepEqual(calls.enable, [{ name: 'pkg', enabled: false }])
  assert.deepEqual(calls.install, [])
  assert.deepEqual(calls.remove, [])
  assert.ok(logs.some((line) => line.includes('disable pkg')))
})

test('enabling a disabled bundle only calls setBundleEnabled(name, true)', async () => {
  const { manager, calls } = fakeManager({ bundles: [bundle({ enabled: false })] })

  const outcome = await toggleStep(manager, { name: 'pkg' }, true, () => {})

  assert.equal(outcome.ok, true)
  assert.deepEqual(calls.enable, [{ name: 'pkg', enabled: true }])
  assert.deepEqual(calls.install, [])
  assert.deepEqual(calls.remove, [])
})

test('a restart-required toggle is a saved change that asks for a restart', async () => {
  const { manager } = fakeManager({
    toggles: () => applied({ application: 'restart-required', restartReason: 'no-hmr', enabled: false }),
  })

  const outcome = await toggleStep(manager, { name: 'pkg' }, false, () => {})

  assert.equal(outcome.ok, true)
  assert.equal(outcome.application, 'restart-required')
  assert.equal(outcome.restartReason, 'no-hmr')
})

test('an overridden toggle is saved, not failed and not restart-required', async () => {
  const { manager } = fakeManager({
    toggles: () => applied({ application: 'overridden', changed: true }),
  })
  const logs: string[] = []

  const outcome = await toggleStep(manager, { name: 'pkg' }, true, (line) => logs.push(line))

  assert.equal(outcome.ok, true, 'the profile write succeeded; overriding it is not a write failure')
  assert.equal(outcome.application, 'overridden')
  assert.ok(logs.some((line) => line.includes('overrides')), 'the log explains why it is not running')
})

test('a cancelled toggle is not reported as applied', async () => {
  const { manager } = fakeManager({
    toggles: () => applied({ application: 'cancelled', changed: false }),
  })

  const outcome = await toggleStep(manager, { name: 'pkg' }, false, () => {})

  assert.equal(outcome.ok, false)
  assert.equal(outcome.message, 'cancelled')
})

test('a bundle-in-use refusal carries a toggle hint, not an upgrade or uninstall hint', async () => {
  const { manager } = fakeManager({ toggles: () => refused('bundle-in-use') })

  const outcome = await toggleStep(manager, { name: 'pkg' }, false, () => {})

  assert.equal(outcome.ok, false)
  assert.equal(outcome.message, 'bundle-in-use')
  assert.match(String(outcome.detail), /重启 DSH/)
  assert.match(String(outcome.detail), /restart DSH/)
  assert.doesNotMatch(String(outcome.detail), /再卸载|再升级/)
})

test('the host diagnostic wins over the built-in hints when present', async () => {
  const { manager } = fakeManager({
    toggles: () => refused('operation-error', 'writer lock held by pid 4242 for 9s'),
  })

  const outcome = await toggleStep(manager, { name: 'pkg' }, true, () => {})

  assert.equal(outcome.ok, false)
  assert.equal(outcome.message, 'operation-error')
  assert.match(String(outcome.detail), /4242/)
})

test('a thrown failure without a code becomes operation-error and keeps its message', async () => {
  const { manager, calls } = fakeManager({
    toggles: () => new Error('profile disposed'),
  })

  const outcome = await toggleStep(manager, { name: 'pkg' }, false, () => {})

  assert.equal(outcome.ok, false)
  assert.equal(outcome.message, 'operation-error')
  assert.equal(outcome.detail, 'profile disposed')
  assert.equal(calls.install.length, 0)
  assert.equal(calls.remove.length, 0)
})

test('readOnlyReason locks both directions before setBundleEnabled is called', async () => {
  for (const reason of ['management-required', 'unaddressable'] as const) {
    for (const target of [true, false]) {
      const { manager, calls } = fakeManager({ bundles: [bundle({ readOnlyReason: reason })] })

      const outcome = await toggleStep(manager, { name: 'pkg' }, target, () => {})

      assert.equal(outcome.ok, false)
      assert.equal(outcome.message, reason)
      assert.ok(outcome.detail !== undefined && outcome.detail !== '')
      assert.deepEqual(calls.enable, [])
      assert.deepEqual(calls.install, [])
      assert.deepEqual(calls.remove, [])
    }
  }
})

test('a bundle whose configuration fails to read can be disabled but not enabled', async () => {
  const broken = bundle({
    enabled: false,
    error: { code: 'patch-invalid', diagnostic: 'Unexpected token in patch row' },
  })

  const enableAttempt = fakeManager({ bundles: [broken] })
  const refusedOutcome = await toggleStep(enableAttempt.manager, { name: 'pkg' }, true, () => {})

  assert.equal(refusedOutcome.ok, false)
  assert.equal(refusedOutcome.message, 'patch-invalid')
  assert.equal(refusedOutcome.detail, 'Unexpected token in patch row')
  assert.deepEqual(enableAttempt.calls.enable, [], 'the host would refuse this; do not even ask')
  assert.deepEqual(enableAttempt.calls.install, [])

  // An enabled bundle with a read problem can still be switched off.
  const offAttempt = fakeManager({
    bundles: [bundle({ enabled: true, error: { code: 'row-missing' } })],
  })
  const offOutcome = await toggleStep(offAttempt.manager, { name: 'pkg' }, false, () => {})
  assert.equal(offOutcome.ok, true)
  assert.deepEqual(offAttempt.calls.enable, [{ name: 'pkg', enabled: false }])
})

test('an unsupported-platform error blocks enabling even when the switch is off', async () => {
  const { manager, calls } = fakeManager({
    bundles: [bundle({ enabled: false, error: { code: 'unsupported-platform' } })],
  })

  const outcome = await toggleStep(manager, { name: 'pkg' }, true, () => {})

  assert.equal(outcome.ok, false)
  assert.equal(outcome.message, 'unsupported-platform')
  assert.deepEqual(calls.enable, [])
})

test('validateStep accepts enable and disable without a version, and refuses unknown verbs', () => {
  assert.equal(validateStep({ name: 'pkg', action: 'enable' }), undefined)
  assert.equal(validateStep({ name: 'pkg', version: '', action: 'disable' }), undefined)
  assert.equal(validateStep({ name: 'pkg', version: '1.0.0', action: 'enable' }), undefined)
  assert.equal(validateStep({ name: 'pkg', action: 'toggle' }), 'invalid-action')
  assert.equal(validateStep({ action: 'enable' }), 'invalid-step')
})

/** Drive `apply` and its registered HTTP route with a fake manager. */
function harness(over: { bundles?: BundleInfo[]; toggles?: Plan } = {}) {
  const calls: Calls = { install: [], remove: [], enable: [] }
  let count = 0
  const manager: PluginManager = {
    async listBundles() {
      return over.bundles ?? [bundle()]
    },
    async registries() {
      return { registry: null, fallbackRegistries: [], resolved: null }
    },
    async installBundle(spec) {
      calls.install.push(spec)
      return applied({ stage: 'install' })
    },
    async removeBundle(name) {
      calls.remove.push(name)
      return applied({ stage: 'remove' })
    },
    async setBundleEnabled(name, enabled) {
      calls.enable.push({ name, enabled })
      const value = over.toggles?.(count++) ?? applied({ enabled })
      if (value instanceof Error) throw value
      return value
    },
    async cancelInstall() {
      return { status: 'not-running' as const }
    },
  }
  let handler: ((req: unknown, res: unknown) => Promise<void>) | undefined
  const ctx = {
    get(name: string) {
      return name === 'pluginManager' ? manager : undefined
    },
    effect(callback: () => () => void) {
      callback()
    },
    on() {
      return () => {}
    },
    webServer: {
      register(route: { handler: (req: unknown, res: unknown) => Promise<void> }) {
        handler = route.handler
        return () => {}
      },
    },
  } as unknown as HostContext
  apply(ctx)

  const call = async (
    method: string,
    path: string,
    body?: unknown,
    remoteAddress = '127.0.0.1',
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    assert.ok(handler !== undefined, 'apply must register its route')
    let status = 0
    let payload = ''
    const res = {
      writeHead(code: number) {
        status = code
      },
      end(text: string) {
        payload = text
      },
      setHeader() {},
    }
    const req = {
      method,
      url: path,
      headers: { host: '127.0.0.1:5727' },
      socket: { remoteAddress },
      async *[Symbol.asyncIterator]() {
        if (body !== undefined) yield Buffer.from(JSON.stringify(body))
      },
    }
    await handler(req, res)
    return { status, body: payload === '' ? {} : (JSON.parse(payload) as Record<string, unknown>) }
  }

  const runToggle = async (action: 'enable' | 'disable') => {
    const started = await call('POST', '/api/plugin-upgrader/job', {
      steps: [{ name: 'pkg', action }],
    })
    assert.equal(started.status, 202, JSON.stringify(started.body))
    const id = String(started.body.id)
    for (let i = 0; i < 200; i += 1) {
      const polled = await call('GET', `/api/plugin-upgrader/job?id=${encodeURIComponent(id)}`)
      assert.equal(polled.status, 200)
      if (polled.body.status === 'finished' || polled.body.status === 'cancelled') {
        return polled.body
      }
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('toggle job did not settle')
  }

  return { call, runToggle, calls }
}

test('POST /job runs an enable batch end-to-end through setBundleEnabled', async () => {
  const { runToggle, calls } = harness({ bundles: [bundle({ enabled: false })] })

  const job = await runToggle('enable')

  assert.equal(job.status, 'finished')
  assert.equal(job.failed, 0)
  assert.equal(job.done, 1)
  assert.deepEqual(calls.enable, [{ name: 'pkg', enabled: true }])
  assert.deepEqual(calls.install, [])
  assert.deepEqual(calls.remove, [])
})

test('POST /job runs a disable batch end-to-end and reports refusals with detail', async () => {
  const { runToggle, calls } = harness({
    toggles: () => refused('bundle-in-use'),
  })

  const job = await runToggle('disable')

  assert.equal(job.status, 'finished')
  assert.equal(job.failed, 1)
  const results = job.results as { ok: boolean; message?: string; detail?: string }[]
  assert.equal(results[0]?.ok, false)
  assert.equal(results[0]?.message, 'bundle-in-use')
  assert.match(String(results[0]?.detail), /重启 DSH/)
  assert.deepEqual(calls.enable, [{ name: 'pkg', enabled: false }])
  assert.deepEqual(calls.install, [])
  assert.deepEqual(calls.remove, [])
})

test('toggle routes stay loopback-only', async () => {
  const { call, calls } = harness()

  const remote = await call(
    'POST',
    '/api/plugin-upgrader/job',
    { steps: [{ name: 'pkg', action: 'disable' }] },
    '192.168.1.20',
  )

  assert.equal(remote.status, 403)
  assert.deepEqual(calls.enable, [])
})
