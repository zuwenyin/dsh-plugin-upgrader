# 29 批量动手前修好 `link:` 链接 —— AGENTS.md §29 的详证

> 判据在 [`AGENTS.md`](../../AGENTS.md) 第 29 条；这里是它的现场：DSH 更新后
> 「一键升级完版本 tab 没了」到底是哪条路径断的、修在什么位置、以及哪些东西
> **不是**兼容性问题。

## 现场：不是 DSH 0.3.0-rc.3 不兼容

2026-12-16 16:00 DSH 桌面端更新到 `0.3.0-rc.3`，12-17 13:44 重启。这次重启的同时
出现了 `D:\DSH` → `D:\MySoftWare\DSH` 的 junction（junction 自己的创建时间就是
13:44:40），而 `DSH_HOME` 仍写成 `D:\DSH`。profile 从这时起通过 junction 访问，
而 profile 里的本插件是

```json
"dsh-plugin-upgrader": "link:D:/DeepseekHarnessWorkspace/dsh-plugin-upgrader"
```

`pnpm-lock.yaml` 里这条链接是**相对**写法：

```yaml
dsh-plugin-upgrader:
  specifier: link:D:/DeepseekHarnessWorkspace/dsh-plugin-upgrader
  version: link:../../../DeepseekHarnessWorkspace/dsh-plugin-upgrader
```

三条路径一放在一起就能算出来：

- 逻辑 profile 目录 `D:\DSH\profiles\desktop`：`..\..\..` = `D:\`，相对写法落到
  `D:\DeepseekHarnessWorkspace\dsh-plugin-upgrader`（对，仓库在这里）。
- 真实 profile 目录 `D:\MySoftWare\DSH\profiles\desktop`：`..\..\..` =
  `D:\MySoftWare`，同一个相对写法落到 `D:\MySoftWare\DeepseekHarnessWorkspace\...`
  （不存在）。pnpm 用**真实路径**解析。

所以 12-17 19:35 那次 `dsh-computer-use-win` 0.7.0 的安装日志里出现：

```
+ dsh-plugin-upgrader 0.0.0 <- ..\..\..\DeepseekHarnessWorkspace\dsh-plugin-upgrader
```

`pnpm add` 对「这次不改」的依赖直接信任 lockfile 里的 `version`，于是它把
`node_modules\dsh-plugin-upgrader` 这个 junction **重新指向了不存在的目录**（0.0.0
就是 pnpm 读不到目标 manifest）。12-18 10:25 的「一键升级」批次第一步又做了一遍。

junction 悬空 → 宿主 `resolveBundleDir`（`@deepseek-ai/dsh-app-boot` 的
`profile.ts`，`existsSync` 跟随链接失败）找不到 bundle → 下一次 HMR reconcile
把它从活动列表里摘掉 → 客户端 `plugins.tab` 的注册随插件消失 → 页面上「版本」
标签直接没有了。`plugin_manager list_bundles` 给出的不是 `incompatible-version`，
而是：

```
availability: "missing"
error: { code: "operation-error", diagnostic: "dsh: cannot resolve profile bundle \"dsh-plugin-upgrader\" ..." }
```

`engines.dsh` 覆盖 `rc.3`；宿主给的是 `missing` / `operation-error` 而不是
`incompatible-version`；修复前用户还能在 rc.3 上打开这一页并点「一键升级」，说明插件
本身在 rc.3 上加载并运行过。**兼容性没问题，断的是 profile 底下的链接。**

## 为什么修在批次开始之前

`manager.installBundle` 的第一步就是 `pnpm add`；它返回时里面已经做过一次 HMR
reconcile。**等它返回再修已经晚了**：那一次 reconcile 已经把本插件摘掉了，执行
`runJob` 的 host 代码即使还在跑，页面上的标签也已经没了。所以
`repairProfileLinks(profileDirFrom())` 放在 `runJob` 的步骤循环和 `pnpm` 之前
（`src/index.ts:427-428`）：

- 成功修好 → 记一行 `profile links: repaired … (package.json, pnpm-lock.yaml, node_modules links)`，
  照常跑批次；
- 没有要修的 → `profile links: already resolve`；
- 需要修但动手失败 → **停批**，不碰任何插件，并把 `profile links` 作为一个失败结果
  交给客户端（`job.total = 1` / `done = 1` / `failed = 1`），页面横幅能看见原因。

它和 `applyTuning` 一样在 profile 的 `package.json.lock` 里做（§22），拿不到锁就
什么都不写、返回 `lock-busy`；读不到 profile、`package.json` 或 `pnpm-lock.yaml` 时
同样不做判断。这些「没看成」的情况只记一行 `profile links: left alone — <reason>`，
批次照常跑、由 pnpm 自己裁决（与重试设置的降级方式一致）。只有**确认需要修、动手却
失败**（写 `package.json` / lockfile 失败、重建链接失败）才停批。

同样的修复在 **`apply()` 末尾**（`src/index.ts`，`recoverPendingDrops` 之后）也跑
一次：加载时 profile 的链接通常还是好的（坏的会连插件一起加载不起来），但 lockfile
里的相对 `link:` 可能已经过时；此刻修好它，下一次从 DSH 自带「已安装」页发起的安装
也不会再把本插件链接弄断。加载时只修、只 `console.warn`，修不了也**不拦加载**——
一个坏 profile 仍然要能打开版本页。加载时这次用 `{ waitMs: 0 }`，不为了等锁拖住插件
加载；批次前的预检仍用正常的 1 秒预算。这次现场里 host 自 12-17 13:44 起没有重启，
12-18 10:25 用户仍能从「版本」页点到一键升级，说明插件在那之前是加载着的；若当时有
这段加载修复，19:35 那次 `pnpm add` 就不会把链接弄断。

## 修什么（`src/host/links.ts`）

一次 pass 只处理 `package.json` 的 `dependencies` / `optionalDependencies` /
`devDependencies` 里 `link:`、`file:` 开头且目标目录确实存在的项：

1. **相对 spec 变绝对**（`:90` `localSpec`、`:122` `absoluteSpecFor`）。
   当逻辑 profile 目录和真实 profile 目录对同一个相对路径给出不同位置时，相对
   spec 对 DSH（按逻辑目录解析）和 pnpm（按真实目录解析）意味着两个目录。把它写成
   绝对路径，两边才指同一个地方。已经是绝对路径的 spec 不动。
2. **lockfile 的 `specifier` / `version`**（`:138` `linkVersionFor`、`:253`
   `rewriteLockEntry`）。`version` 按真实 profile 目录重新算相对路径，如
   `link:../../../../DeepseekHarnessWorkspace/dsh-plugin-upgrader`；跨盘符
   （Windows 上 `relative` 返回绝对路径）就写绝对的 `link:`，pnpm 同样认。
   只改 `importers` 下 `.` 这个 importer 里、名字匹配且 specifier 是当前 spec 或
   另一个本地路径的那一条；其他依赖、其他字段、缩进、CRLF、末尾换行一律逐字节保留。
   YAML 标量只在必要时加单引号（`: `、` #`、开头是 YAML 指示符等）。
3. **`node_modules/<name>` 链接**（`:417` `repairLink`）。缺失、悬空或指向别处的
   symlink/junction 删掉重建成目标目录；`node_modules` 本身不存在时不代建整个目录；
   已经是真实目录/文件（pnpm 的 hoisted 副本）则不碰。Windows 用 junction，POSIX
   用目录 symlink。

写文件都走 `${target}.upgrader-tmp` + `renameSync`（`:360` `writeAtomic`），和
`manifest.ts` 的写盘方式一致。所有判断都在锁内、从盘上现读；一次 pass 没改任何东西
时**一个字节都不写**，第二次调用必然是 `unchanged`。

对应的 npm 行为（2026-12-18 在本机用 DSH 自带的 pnpm 11.28.5 实测）：

- `pnpm add` 信任 lockfile 的 `version`：`version` 是 3 个 `..` 时，即使
  `package.json` 里是绝对 spec，也会重新链接到不存在的 `D:\MySoftWare\...`；
- lockfile 的 `version` 改成 4 个 `..`、并手工修好（或删掉重建）`node_modules` 链接
  之后，同一份 `package.json` 下再跑 `pnpm add` 和 `pnpm install` 都保持正确；
- `pnpm install`（而不是 `add`）会按 `package.json` 的绝对 spec 重写 lockfile 并
  修好悬空链接——所以现场的一次性修复也可以直接在 profile 里跑
  `pnpm install`。但**不能只依赖这个**：升级批次本身只跑 `pnpm add`。

## 现场修复记录（2026-12-18）

- 备份：`D:\DSH\profiles\desktop\package.json.20261218-linkfix.bak`、
  `pnpm-lock.yaml.20261218-linkfix.bak`。
- 用编译后的 `lib/host/links.js` 对 live profile 跑了一次 `repairProfileLinks`：
  `manifestChanged: false`、`lockfileChanged: true`、`linksRepaired:
  ["dsh-plugin-upgrader"]`。
- 之后 `plugin_manager list_bundles` 从 `availability: "missing"` 变回
  `availability: "profile"`、`version: 1.12.2`、`rows: [{rowId: "plugin-upgrader"}]`；
  `set_bundle` 关→开（`dsh-plugin-upgrader`）后 `list_plugins` 出现
  `include:plugin-upgrader` / `fiberPhase: active`，版本 tab 的 host 半边恢复。
- 没有重启 DSH；页面若仍停在旧 boot 上，刷新（Ctrl+R）或重开插件页即可拿到新的
  client boot。这不是插件兼容性问题，不需要版本豁免，也不要把 DSH 的 packaged 副本
  当补丁目标。

## 守护（`test/links.test.ts`，18 条）

测试用一个「真实目录比逻辑目录深一层」的临时布局（`base/MySoftWare/DSH` 与
`base/DSH` junction，复刻 `D:\DSH` → `D:\MySoftWare\DSH`）：

| 行 | 用例 | 钉住什么 |
|---|---|---|
| 176 | `local specs resolve relative paths…` | `localSpec` 按逻辑目录解析、`link:`/`file:` 识别、registry 值不误判 |
| 198 | `the lock version is relative to the real profile directory` | `linkVersionFor` 从真实目录算相对路径；跨盘符绝对写法 |
| 214 / 230 / 243 / 256 / 278 | `rewriteLockEntry…` | 只改目标块；拒绝 specifier 不符的 registry 条；接受之前修到一半留下的旧本地 specifier；保留 CRLF 且无变化返回 `undefined`；忽略其他 importer 与正确加引号 |
| 307 | `an absolute link spec and a stale relative lock version…` | 绝对 spec + 旧相对 lock → lock 改成 4 个 `..`、悬空 junction 指向仓库；二次 pass `unchanged` 且不写盘 |
| 341 | `a relative link spec that only resolves logically…` | 相对 spec 变绝对，`package.json` 与 lockfile 同步改，其他依赖与 `dsh.profile` 保留 |
| 379 / 400 | `a wrong node_modules link…` / `a real directory under node_modules…` | 只重建链接，不覆盖真实目录 |
| 419 / 446 | `a missing target and an alias-free profile…` / `a held writer lock…` | 目标不存在、非 junction profile、拿不到锁时一个字节都不写 |
| 469 / 513 | `the log line…` / `toPosixPath…` | 日志文案、路径分隔符 |
| 519 | `a stale relative lock specifier is brought up to the manifest spec` | 旧相对 specifier 会被同步成 manifest 里的绝对写法，不只改 version |
| 541 | `apply() repairs a stale profile link when the plugin loads` | 加载路径确实接了修复：`profileContext` 指向旧 profile 时，`apply()` 返回前 lockfile 与 junction 已修好 |
| 578 | `a specifier rewrite survives a hand-edited lock entry with no version line` | 手改/截断的 lock 条目缺 `version:` 时，已匹配到的 `specifier` 改写不能被丢掉 |

**真的会红**：把 `rewriteLockEntry` 的 `version` 分支或 `repairProfileLinks` 的
`repairLink` 调用改成哨兵（不写/不修），307、341、379 中的对应断言会失败（实测：
`repairLink` 直接 `return false` 时 307、379 红；不写 `version` 时 214/243/256/278/
307/341 红；不做相对 spec 归一化时 341 红）；把 `quoteScalar` 的引号处理去掉，
278 的 ` #` 用例会失败。把 `apply()` 末尾的加载修复去掉，541 会红；把「缺 `version:`
行就 `return undefined`」的旧写法放回去，578 会红。改回后 18 条全绿。
