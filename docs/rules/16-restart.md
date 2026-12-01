# 16 「需要重启」要给出一条能完成重启的路 —— AGENTS.md §16 的详证

> 判据在 [`AGENTS.md`](../../AGENTS.md) 第 16 条；这里是它的详证页：为什么、当年怎么坏的、
> 完整行号清单。下面的「原文」是 2026-11-04 拆分层时的原样存档，一字未删；**它对「页面做不到
> 重启」的判断已被 2026-12-01 的实现取代**，见下一节。

## 现行契约（2026-12-01：按钮真的会重启）

原文说「页面做不到」，那在当时是对的：桌面壳把 `relaunch` 放在主进程里，且
`desktop-product` 的 `createProductApi()` 只暴露
`protocolVersion / fileActions / browser / fileDrag / deviceInfo / keyboard / shortcuts / updates`
——**没有任何 restart/quit 通道**，`dsh-desktop-host` 收的 IPC 也只有
`starting|ready|platform-session|shutdown-complete|fatal|update-tasks|file-drag-resource|quit-inspection`。
所以页面永远调不到外壳的重启。**但宿主自己能结束自己**，这条通道不需要改外壳：

1. 宿主（DSH 后端）是 Electron 主进程的**子进程**，桌面版的 `process.ppid` 就是应用主进程。
2. `POST /api/plugin-upgrader/restart` 写一个 detached 助手中继出去，立刻回 `202`。
3. 助手等一会儿（先让 HTTP 应答落地），`taskkill /PID <appPid> /T /F` 干掉整棵树，再重新
   `spawn` 应用可执行文件。整棵树一起走，**不会有任何错误对话框**。

四个不能改的细节，每个都是踩过才知道的：

- **必须用 `cmd.exe /c start "" /b <helper>` 中继。** 直接 detached `spawn` 出来的助手仍是宿主的
  子孙，`taskkill /T` 会连它一起杀掉，重启永远不会发生；`start` 把它挂到 `cmd.exe` 名下，
  才有命活到动手的时候。
- **`ELECTRON_RUN_AS_NODE` 的账要分两头算，不能一刀切。** 宿主就是 Electron 可执行文件的 Node
  模式，这个变量**必须**留着给助手——没有它 `DeepSeek Harness.exe` 不会当脚本跑，助手一行都不
  执行。但它**不能**传给应用，否则得到一个无界面的 node 进程，看起来像「重启之后什么都没了」。
  所以清的是**拉起应用的那一行**：`relayCommand()` 只有 `start "" /b`（保留变量），
  `launchCommand()` 是 `set "ELECTRON_RUN_AS_NODE=" && start "" "<app>" --updated`（先清再拉）。
  两条都在 `cmd.exe` 里做，于是助手源码里一个 `process.env` 都不用写——**`credentials` 信号
  因此仍然是零命中**（§15）。
  这两行都必须用 `windowsVerbatimArguments: true` spawn：不加的话 Node 会重新加引号，
  `cmd.exe` 解析不了，而 stdio 是忽略的，**失败是静默的**（表现就是「点了没反应」）。
- **必须带 `--updated` 拉起，否则窗口会「回来但躲在后面」。** 外壳里 `raiseAfterUpdate` 只在
  `process.argv.includes("--updated")` 时为真，而 `enterWorkspace()` 里只有它为真才
  `moveTop(); focus()`，否则**只 `show()` 不抢焦点**——新窗口出现在用户正看着的东西后面，
  看起来就像「重启之后只剩托盘图标」。 `--updated` 在外壳里**只有这一个读取点**，且会被
  `enterWorkspace` 消费后清掉（welcome 分支先清），所以它不会把应用当成真的刚更新过。
  这条同时解释了为什么 `taskkill` 之后不能靠「再点一次图标」补救：托盘那条路走
  `focusPrimaryWindow()`，是有焦点，但那要用户自己去点。
- **宿主自己不要 `process.exit()`。** 外壳把「非停止状态下的宿主退出」当故障，弹
  `startupFailed` 恢复框；让助手 `taskkill` 整棵树就不会走到那条路。

能做与不能做，**如实分档，不许含糊**：

| 情形 | `canRestart` | 页面给什么 |
|---|---|---|
| desktop + Windows + 拿得到 `appPid` | `true` | 「重启 DSH」按钮，点了就真重启 |
| cli（终端启动） | `false` | 当初那条命令行 |
| 非 Windows、或读不到 `appPid` | `false` | 同上，按 cli 处理 |

`canRestart` 在**宿主**算好（`hostinfo.ts` 的 `buildHostInfo`），页面只看这个字段，不要自己拿
`kind` 再推一遍——两份判断迟早会不一致，而不一致的那天就是「页面说能、宿主 409」。

重启会换端口（宿主绑的是临时端口，实测 `4672` → `10951`），所以旧页面在重启后**必然作废**：
`requestRestart()` 成功后就报「已经开始了」，**不要**许诺「我盯着它回来」——那条路留给
cli 的手动重启（pid 轮询仍然照着原文跑）。

**批次在跑时不重启**：`POST restart` 先问 `activeJob()`，有活批就回 `409 { error: 'busy', id }`。
pnpm 正在写盘的时候把应用杀掉，profile 会停在装了一半的状态；journal 能在下次启动时收拾，
可用户等的那一批已经白等了。这个判断**排在 `canRestart` 之前**——"等一下" 是用户唯一能自己
解决的那一个，先说它。页面把 `busy` 和「起不来」分成两句话（`copy.ts` 的 `restartBusy` 与
`restartFailed`），**不要**合并：一句是等，一句是坏了。

## 原文（2026-11-04 快照）

## 16. 「需要重启」要给出一条能完成重启的路，而不是一句话

**不可退化。** 1.6.3 之前，`restart-required` 只换来一句「需要重启 DSH 才会生效」，
用户读完仍然不知道下一步做什么。页面**做不到**重启（桌面壳把 relaunch 放在主进程里，
终端启动的宿主也没人替它拉起），但「做不到」不等于「只能沉默」。

- 横幅上的「重启 DSH」按钮由**结果**决定：`application === 'restart-required'`
  置 `restartPending`，开新批次时清掉。**不要改成看 `banner.tone === 'warn'`**——
  同一个 `warn` 还兼着「这一页没有提供安装入口」和「刷新被拦住了」，只有其中一种
  是重启能解决的（`Tab.ts:98` / `:443`）。
- 对话框按 `kind` 分两种说法：`desktop` → 退出应用再打开；`cli` → 给出**当初那条命令行**，
  含空白的参数已加引号，可原样粘贴。桌面版**故意不给命令**：把子进程的 argv 重放一遍
  等于在同一个 profile 上再起第二个宿主（`hostinfo.ts:87`）。
- `kind` 从 `process.argv[1]` 判断，不读环境变量：外壳拉起的入口是
  `dsh-desktop-host/lib/index.js`，别的启动方式落不到那个路径
  （`hostinfo.ts:44` `DESKTOP_ENTRY`、`:57` `hostKindOf`）。
- **pid 是这条链路唯一有意义的信号**，而且**每次现算**（`src/index.ts:477` 用
  `Date.now() - process.uptime()*1000`，不缓存）：缓存会让一次真的重启看起来像卡住。
  页面每秒问一次，直到 pid 变了才往下走（`RestartDialog.ts` `PROBE_MS = 1000`）。
- **确认重启之后的刷新**必须走 `reloadWhenBootDocumentFresh`（§4），不要换成
  `location.reload()`：新的宿主可能已经轮换到这一页加载不了的那一代 batch。
- **等待是自动开始的，按钮只是「再查一次」。** 对话框拿到 pid 就立刻开等，不等用户点；
  按钮写成「重新检查」而不是「重启好了，刷新页面」——后者读起来像「按它就是重启」，
  而这个页面从来没有那个能力（`RestartDialog.ts` 的 `beginWaitRef` / `checkAgain`）。
- **两分钟是「不再声称在等」，不是「停止等待」**（`RestartDialog.ts` `WAIT_LIMIT_MS = 120_000`）。
  退出再打开 DSH 要花多久由人决定，超时把人赶进死胡同、还得回来按按钮，是最没道理的
  那种失败。超时后转 `idle` 说一句「还没换新进程——重新打开 DSH 后这一页会自己刷新」，
  **timer 继续跑**；pid 一变照样自动 reload。判断规则抽在 `probeVerdict`：
  pid 变了就是重启（多晚都算）、pid 读不到不算重启、deadline 只报告不终止。
- **关掉对话框必须停掉轮询。** timer 放在 `timerRef` 里，unmount 时清掉：否则关掉之后
  它仍会继续问，并在你离开很久之后 reload 页面。同理 `beginWaitRef` 在 effect 里赋值，
  不在渲染期间写 ref。
- **「卡住了」有两种，不能合并成一句。** pid 没变（旧进程还在）和 pid 变了但页面刷不动
  （`restartReloadBlocked`）都会落到 `stalled`，但前者叫人「再确认旧进程退出」，后者叫人
  「再重启一次 DSH」。所以 `stalled` 渲染的是 `problem`（`stalledMessage`），
  只有 `problem` 为空才用 `restartStillOld`——把「宿主已重启」说成「还没换新进程」
  会把人引到错误的方向。
- 文案里不许说页面能重启宿主（`copy.ts` 的 `restartBody` 中英都写明了做不到）。
  > **2026-12-01 已作废**：desktop + Windows 现在真的会重启，`restartBody` 已改写。
  > 仍然成立的是它的反面：**做不到的情形（cli / 非 Windows）不许许诺**，见「现行契约」分档表。

**代码：** `src/host/hostinfo.ts`、`src/index.ts:477`、`src/client/api.ts` `readHostInfo`、
`src/client/components/RestartDialog.ts`、`src/client/components/Tab.ts:98`、`src/client/copy.ts`
的 `restart*` 一组、`src/client/styles.ts` 的 `.dsh-pu-cmdbox` / `.dsh-pu-cmd`。

**守护：** `test/hostinfo.test.ts`（10 条）、`test/copy.test.ts`（3 条）、
`test/restart-dialog.test.ts`（8 条：无理由时说「还没换新进程」、有理由时原样保留、
只有空白也算没有理由；pid 变了多晚都算重启、pid 没到点继续等、读不到不算重启、
deadline 只报告不终止）。

---

## 行号校对（2026-11-04）

逐条 `grep` 复核，**行号以 `src/` 下的实际文件为准**。

| AGENTS.md 里写的 | 实际位置 | 结论 |
|---|---|---|
| `src/index.ts:477` `Date.now() - process.uptime()*1000` | `src/index.ts:591` `const startedAt = Date.now() - Math.round(process.uptime() * 1000)` | ⚠️ 漂移 +40 行；且原文省略了 `Math.round(...)` 这一层 |
| —— 同一个 `GET host` 路由块 | `src/index.ts:584` `if (req.method === 'GET' && route === 'host')` | 供参考：路由块起点 |
| `src/client/api.ts` `readHostInfo` | `src/client/api.ts:240` | ✅ 一致（原文没写行号，**从来没有**在 `src/index.ts` 里，这条要在拆分时保持原样） |
| `Tab.ts:98` `restartPending` | `src/client/components/Tab.ts:98` `const [restartPending, setRestartPending] = React.useState(false)` | ✅ 一致 |
| `Tab.ts:443` 按钮渲染 | `src/client/components/Tab.ts:443` `restartPending` | ✅ 一致 |
| `hostinfo.ts:87` `relaunchCommand` | `src/host/hostinfo.ts:87` `export function relaunchCommand(execPath, argv, kind)` | ✅ 一致 |
| `hostinfo.ts:44` `DESKTOP_ENTRY` | `src/host/hostinfo.ts:44` `const DESKTOP_ENTRY = /[\\/]dsh-desktop-host[\\/]lib[\\/]index\.js$/i` | ✅ 一致 |
| `hostinfo.ts:57` `hostKindOf` | `src/host/hostinfo.ts:57` `export function hostKindOf(entry: string): HostKind` | ✅ 一致 |
| `RestartDialog.ts` `PROBE_MS = 1000` | `src/client/components/RestartDialog.ts:24` `const PROBE_MS = 1000` | ✅ 符号在，无行号可对 |
| `RestartDialog.ts` `WAIT_LIMIT_MS = 120_000` | `src/client/components/RestartDialog.ts:32` `const WAIT_LIMIT_MS = 120_000` | ✅ 符号在 |
| `RestartDialog.ts` `beginWaitRef` | `src/client/components/RestartDialog.ts:128` 声明、`:143` 调用、`:249` 在 effect 里赋值 | ✅ 符号在 |
| `RestartDialog.ts` `checkAgain` | `src/client/components/RestartDialog.ts:259` | ✅ 符号在 |
| `RestartDialog.ts` `timerRef` | `src/client/components/RestartDialog.ts:118` 声明、`:157` unmount 清理、`:236` 赋值 | ✅ 符号在 |
| `RestartDialog.ts` `probeVerdict` / `stalledMessage` | `src/client/components/RestartDialog.ts:82` / `:52` | ✅ 符号在 |
| `RestartDialog.ts` 调 `reloadWhenBootDocumentFresh` | `src/client/components/RestartDialog.ts:212` | ✅ 符号在（定义在 `src/client/boot.ts:126`，见 §4） |
| `copy.ts` `restartBody` | `src/client/copy.ts:82`（zh）、`:226`（en） | ✅ 一致（未写行号） |
| `copy.ts` `restartStillOld` / `restartReloadBlocked` | `src/client/copy.ts:92`/`:237`、`:93`/`:238` | ✅ 符号在 |
| `styles.ts` `.dsh-pu-cmdbox` / `.dsh-pu-cmd` | `src/client/styles.ts:143` / `:144` | ✅ 符号在 |

**结论：§16 只有一个行号漂移**——`src/index.ts:477` → `src/index.ts:591`。
其余 `path:line` 全部仍然指对地方。拆分后 fragment 里一律不写行号。

### 守卫的条数复核

| 文件 | AGENTS.md 写的 | 实际 | 结论 |
|---|---|---|---|
| `test/hostinfo.test.ts` | 10 条 | 10 条 | ✅ |
| `test/copy.test.ts` | 3 条 | 3 条 | ✅ |
| `test/restart-dialog.test.ts` | 8 条 | 8 条 | ✅ |

`test/restart-dialog.test.ts` 的 8 条正是原文点名的那 8 种情形：无理由时归咎旧进程、
有理由时保留理由、空白理由不算理由、pid 变了多晚都算重启、pid 没变且过点转 idle、
pid 没变未到点继续等、读不到不算重启、不允许报 deadline 的等待永不放弃。

---

## 行号校对（2026-12-01，重启功能落地后）

上一节的表**只在原样保留的语境里成立**；本轮加了路由与文件，行号整体后移，以下为准。

| 位置 | 实际 |
|---|---|
| `src/index.ts` `GET host` 分支 | `const info = hostInfo()`，`hostInfo()` 定义在 handler 上方，仍用 `Date.now() - Math.round(process.uptime() * 1000)` |
| `src/index.ts` `POST restart` 分支 | 在 404 兜底之前；批次在跑时 `409 { error: 'busy', id }`（**先**于 `canRestart` 判断）；做不到时 `409 { error: 'restart-unsupported', kind }`，成功 `202 { restarting: true }` |
| `src/host/relaunch.ts` | `RESTART_DELAY_MS = 1500`、`HANDOVER_MS = 1500`、`HELPER_NAME = 'dsh-plugin-upgrader-restart.cjs'`、`RAISE_ARGUMENT = '--updated'`；`helperScript` / `relayCommand`（保留变量）/ `launchCommand`（清变量 + 带 `--updated`）/ `writeHelper` / `startRelauncher` |
| `src/host/hostinfo.ts` | `HostInfo` 增加 `canRestart` / `appPid` / `appPath`；判定在 `buildHostInfo`，可注入 `appPid` / `platform` |
| `src/client/api.ts` | 新增 `requestRestart()`，紧邻 `readHostInfo()` |
| `src/client/components/RestartDialog.ts` | `Phase` 增加 `'started'`；新状态 `restart: 'idle'|'asking'|'failed'`、`restartNow()`、`canRestart` |

### 守卫的条数复核（2026-12-01）

| 文件 | 条数 | 覆盖 |
|---|---|---|
| `test/hostinfo.test.ts` | 14 | 原 10 条 + `canRestart` 的四种取值（desktop/win32 放行、cli 拒绝、darwin 拒绝、`appPid` 为 0/-1/自身 pid 拒绝） |
| `test/copy.test.ts` | 4 | 原有 3 条（键对齐、非空、重启说明）+ `restartNow` / `restartStarting` / `restartStarted` / `restartUnsupported` 各自的说法不打架 |
| `test/restart-dialog.test.ts` | 8 | 未改：`probeVerdict` / `stalledMessage` 的规则与重启方式无关 |
| `test/relaunch.test.ts` | 9 | 助手脚本：延迟后杀、杀在拉起之前、拉起在 `setTimeout` 里、**源码里没有 `process.env`**、路径按 JSON 转义、`detached`+`unref`；`launchCommand` 先清变量再拉、拉的就是那一行、**结尾必须是 `--updated`**；`relayCommand` 保留变量且用 `start /b`；以及 `writeHelper` 写出的正是这份文本 |
| `test/restart-route.test.ts` | 2 | `POST restart` 走真路由：批次在跑时 `409 busy` 且带上那个 job 的 id；没有批次时这台机器不是 desktop，回 `409 restart-unsupported` + `kind: 'cli'`，**不 spawn** |

