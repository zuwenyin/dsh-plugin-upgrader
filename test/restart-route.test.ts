import test from 'node:test'
import assert from 'node:assert/strict'

import { apply } from '../src/index.ts'
import type { HostContext, PluginManager, ChangeResult } from '../src/host/manager.ts'

/**
 * The regression this pins.
 *
 * The restart button stops the whole application. Pressing it while a batch is
 * running kills pnpm in the middle of a write, which is how a profile ends up
 * half installed — the journal would recover it on the next start, but only
 * after the upgrade the user was waiting for has already been thrown away.
 *
 * So the host refuses: the checks run in the order the route declares, and
 * `busy` comes first because it is the only one the user can clear by waiting.
 */

/** A manager whose install hangs until the test releases it. */
function manager(): { pluginManager: PluginManager; release: () => void } {
  let open = (): void => {}
  const held = new Promise<void>((resolve) => {
    open = resolve
  })
  return {
    release: () => {
      open()
    },
    pluginManager: {
      async listBundles() {
        return []
      },
      async registries() {
        return { registry: null, fallbackRegistries: [], resolved: null }
      },
      async installBundle() {
        await held
        return { name: 'x', changed: true, application: 'applied' } as unknown as ChangeResult
      },
      async removeBundle() {
        return { name: 'x', changed: true, application: 'applied' } as unknown as ChangeResult
      },
      async setBundleEnabled() {
        return { name: 'x', changed: true, application: 'applied' } as unknown as ChangeResult
      },
      async cancelInstall() {
        return { status: 'not-running' as const }
      },
    } as unknown as PluginManager,
  }
}

/** A context whose web server records the route handler instead of serving it. */
function context(bundle: PluginManager): (req: unknown, res: unknown) => Promise<void> {
  let handler: ((req: unknown, res: unknown) => Promise<void>) | undefined
  const ctx = {
    get(name: string) {
      return name === 'pluginManager' ? bundle : undefined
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
  assert.ok(handler !== undefined, 'apply must register its route')
  return handler as (req: unknown, res: unknown) => Promise<void>
}

/**
 * Drive the handler with one request and collect the JSON body it writes.
 *
 * @param handler - the registered route handler.
 * @param method - the HTTP method.
 * @param path - the request path.
 * @param body - the JSON body to send, when the route reads one.
 * @returns the status and parsed body.
 */
async function call(
  handler: (req: unknown, res: unknown) => Promise<void>,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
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
    headers: { host: '127.0.0.1:10036' },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body))
    },
  }
  await handler(req, res)
  return { status, body: payload === '' ? {} : (JSON.parse(payload) as Record<string, unknown>) }
}

/**
 * Poll the job until it is no longer running.
 *
 * @param handler - the registered route handler.
 * @param id - the job to wait for.
 */
async function settle(
  handler: (req: unknown, res: unknown) => Promise<void>,
  id: string,
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const polled = await call(handler, 'GET', `/api/plugin-upgrader/job?id=${encodeURIComponent(id)}`)
    if (polled.body.status !== 'running' && polled.body.status !== 'queued') return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail('the batch never settled')
}

test('a restart is refused while an upgrade is running', async () => {
  const bundle = manager()
  const handler = context(bundle.pluginManager)
  let started: { status: number; body: Record<string, unknown> } | undefined
  try {
    started = await call(handler, 'POST', '/api/plugin-upgrader/job', {
      steps: [{ name: 'left-pad', version: '1.0.0' }],
    })
    assert.equal(started.status, 202, 'the batch should start')

    const refused = await call(handler, 'POST', '/api/plugin-upgrader/restart')
    assert.equal(refused.status, 409, 'restarting mid-batch must be refused')
    assert.equal(refused.body.error, 'busy')
    assert.equal(
      refused.body.id,
      started.body.id,
      'the refusal names the batch that is in the way, so the page can say what to wait for',
    )
  } finally {
    /**
     * Always release the install, even when an assertion above threw. A hung
     * batch keeps the job store's promise pending, and Node then waits on it
     * forever — the sentinel run of this very test hung instead of failing
     * until this `finally` was here.
     */
    bundle.release()
  }
  /**
   * Wait for the batch to settle before the next test. The job store lives on
   * `globalThis` (that is the point of it, §19), so a batch still marked
   * running would leak into the next test and make its restart look busy.
   */
  await settle(handler, started.body.id as string)
})

test('with no batch running, a restart says why it cannot happen instead of pretending', async () => {
  const bundle = manager()
  bundle.release()
  const handler = context(bundle.pluginManager)
  const refused = await call(handler, 'POST', '/api/plugin-upgrader/restart')
  /**
   * This test process is not a desktop host — `argv[1]` is the test runner, so
   * `canRestart` is false. The route must then refuse rather than spawn a
   * helper that would find nothing to stop, and it must name the kind so the
   * page knows to fall back to the command line.
   */
  assert.equal(refused.status, 409)
  assert.equal(refused.body.error, 'restart-unsupported')
  assert.equal(refused.body.kind, 'cli')
})
