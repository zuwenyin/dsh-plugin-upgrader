# 06 镜像落后要让用户看见 —— AGENTS.md §6 的详证

> 判据在 [`AGENTS.md`](../../AGENTS.md) 第 6 条；这里是它的详证页：为什么、当年怎么坏的、
> 完整行号清单。下面的「原文」是 2026-11-04 拆分层时的原样存档，一字未删。

## 原文（2026-11-04 快照）

## 6. 镜像落后要让用户看见

**不可退化。** 配置的 registry 上没有的版本**装不了**（`ERR_PNPM_NO_MATCHING_VERSION`
会把同批无关的包一起拖死）。镜像自己的文档不会说「我落后了」，它只是不列那个版本。

- 当配置源不是 `https://registry.npmjs.org` 时，额外问一次上游，列出
  「已发布但本镜像没有、且高于已安装版本」的版本，新版本在前。
- 读不到上游 → 报告「没有缺口」，不要报告「全部缺失」。

**代码：** `src/host/registry.ts:556` `versionsMissingFromMirror`、`:531` `UPSTREAM_REGISTRY`、
`:615` `upstreamLatestVersion`（先问 `dist-tags` 的闸门）；
`src/host/overview.ts:319` 调用、`:395` 写入 `row.mirrorMissing`；
渲染 `src/client/components/PluginRow.ts:113`，文案 `src/client/copy.ts:55` `mirrorBehind`。

**守护：** `test/mirror-gap.test.ts`（8 条）。

---

## 为什么这条存在

镜像（`registry.npmmirror.com` 这类）落后于 npm 时，**它自己的文档里没有任何痕迹**：
不报错、不标记「未同步」，只是那个版本号不在 `versions` 里。于是三种症状叠在一起，
用户看到的是「已是最新版」，而实际上 `pnpm add pkg@x.y.z` 会直接
`ERR_PNPM_NO_MATCHING_VERSION`——而且这个错会让**同一批里无关的包一起失败**
（一次 job 是一个 pnpm 事务），所以它不只是「少一个按钮」。

反过来的坑是修法本身：上游读不到时如果按「查不到的版本都算缺口」处理，就会把
所有版本都标成「可装但镜像没有」，等于把一个网络抖动变成一屏红字。原文那句
「读不到上游 → 报告『没有缺口』」就是钉这个方向的：**沉默 ≠ 缺失**，
两边的失败都要按「少说」而不是「多说」处理。

## 先问 `dist-tags`，不是先读整份上游文档（2026-12-02）

原来这条闸每次页面加载都要为**每个**已安装包拉一份上游完整 packument，只为比版本号。
本机实测（10 个已安装包、`registry.npmmirror.com`）：

| 做法 | 墙钟 | 流量 |
|---|---|---|
| 读 9 份上游完整 packument | **9.1 s** | **17.4 MB**（`billion-context` 单包 15.5 MB） |
| 读 9 份上游 `/-/package/<名>/dist-tags` | **1.96 s** | **0.02 MB** |

`latest` 一致就说明镜像没落后：镜像只有拷贝过某个版本才会把它列为 `latest`，
而 `latest` 正是页面提供的那个版本、也是 pnpm 会装的那个。9/9 包两边 `latest`
完全相同。所以现在的顺序是：

1. `upstreamLatestVersion` 问 `/-/package/<名>/dist-tags`（几百字节）。
2. 读不到 → `[]`（§「沉默 ≠ 缺失」）。
3. 与镜像的 `dist-tags.latest` 相同 → `[]`，**完整 packument 一个字节都不读**。
4. 只有真的不一致，才 `fetchPackument(UPSTREAM_REGISTRY, …)` 做逐一比对。

第 4 步的比对逻辑一字未改，所以「只报高于已安装的版本」「新版本在前」都不变；
镜像确实落后时仍然能列出全部缺口，只是不再为「没落后」付那 17 MB。

## 行号校对（2026-12-02）

| AGENTS.md 里写的 | 实际位置 | 结论 |
|---|---|---|
| `src/host/registry.ts:376` `versionsMissingFromMirror` | `src/host/registry.ts:556` | ⚠️ 漂移 |
| `src/host/registry.ts:352` `UPSTREAM_REGISTRY` | `src/host/registry.ts:531` | ⚠️ 漂移 |
| `src/host/overview.ts:236` 调用并写入 `row.mirrorMissing` | 调用 `src/host/overview.ts:319`；写入在 `:395`（写作 `entry.mirrorMissing = missing`） | ⚠️ 漂移 |
| `src/client/components/PluginRow.ts:113` 渲染 | `src/client/components/PluginRow.ts:113` | ✅ 一致 |
| `src/client/copy.ts:55` `mirrorBehind` | `src/client/copy.ts:55` | ✅ 一致 |
| `test/mirror-gap.test.ts`（5 条） | 8 个 `test(...)` | ⚠️ 三条新增 |

`row.mirrorMissing` 这个名字在实现里其实是 `entry.mirrorMissing`（循环里的局部变量叫
`entry`，`row` 是它的对外类型名 `OverviewRow`）。字段本身在
`src/host/overview.ts:95`（`OverviewRow`）与 `src/client/types.ts:61`（客户端类型）各声明一次。

## 八个守护用例（`test/mirror-gap.test.ts`）

| 用例 | 守什么 |
|---|---|
| `versions the mirror lacks are reported, newest first` | 真落后时要能列全、要降序 |
| `a mirror whose latest matches upstream is not asked for a packument` | 闸门：`latest` 相同就不许读上游 packument |
| `nothing is reported when the profile already uses the upstream registry` | 尾斜杠要先剥，白问一次都不行 |
| `versions at or below what is installed are never reported` | 只报高于已安装的 |
| `an unreadable upstream is reported as no gap, not as every version missing` | 「读不到 → 没有缺口」，改成「全部缺失」必须红 |
| `the upstream latest is cached and reused across two checks` | 同一进程内不重复问 |
| `a mirror that is current reports nothing` | 基准 |
| `a document the caller already holds is not read a second time` | 强制刷新时不重复读镜像文档 |

`an unreadable upstream …` 那条是「读不到上游 → 没有缺口」那句禁令的守卫，改成「全部缺失」它必须红。

## 补记：原文没写但同属一条链的东西

- `versionsMissingFromMirror` 的第一道闸就是源判定：
  `if (base.replace(/\/+$/, '') === UPSTREAM_REGISTRY) return []`
  （`src/host/registry.ts:565`）——尾斜杠要先剥掉再比，否则 `https://registry.npmjs.org/`
  会被当成「镜像」，白问一次上游。
- `versionsMissingFromMirror` 现在接一个可选的 `known` 参数：调用方（`buildOverview`）
  刚刚已经读过镜像文档，传进来就不必再读一次。强制刷新时那是每包一次的整份重传。
- 上游 `dist-tags` 和上游 packument 共用 `cache`，但键不同
  （`` `${UPSTREAM_REGISTRY}|dist-tags|${name}` `` 对 `` `${base}|${name}` ``），
  所以两者不会互相顶掉；失败的记录同样按 `PACKUMENT_RETRY_MS` 短缓存。
- 渲染端 `src/client/components/PluginRow.ts:113` 处只显示前 3 个版本，
  超出部分以 `…` 结尾（`:120-121`）；`title` 属性里给全量。
