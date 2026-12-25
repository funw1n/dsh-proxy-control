# DSH 网络代理控制（dsh-proxy-control）

为 DeepSeek Harness 桌面客户端增加一个原生设置页：**设置 → 网络代理**。它解决 DSH 原先只在启动时读取一次 `HTTP_PROXY / HTTPS_PROXY / ALL_PROXY` 的单点故障：代理软件一退出，模型连接就断，甚至无法在对话里切回直连。

![DSH 设置 → 网络代理：自定义 HTTP 代理不可达时自动回退直连](docs/screenshots/05-lan-proxy-fallback.png)

> 实际界面：**设置 → 网络代理**。使用自定义 HTTP 代理时，如果检测到代理端口不可达，会自动暂停使用代理并显示“已自动回退直连”。

## 实现后的行为

- **默认直连**：插件加载后立即把 DSH 进程内的出站调度器切为直连，并清除子进程环境里的代理变量，所以不再依赖 Clash 存活。
- **三种模式**
  - `direct` 直连：不使用任何代理，推荐。
  - `env` 跟随启动环境：沿用启动 DSH 时的 `HTTP_PROXY / HTTPS_PROXY / ALL_PROXY / NO_PROXY`。
  - `custom` 自定义代理：只给 DSH 指定一个 `http://` 或 `https://` 代理（例如 Clash 混合端口 `http://127.0.0.1:7877`），可填绕过地址；SOCKS/PAC 会被明确拒绝。
- **自动回退**：非直连模式下每 3 秒对所选代理做一次 TCP 端口探测；代理不可达时自动改用直连调度器，端口恢复后自动切回自定义代理。关闭开关后则始终按所选模式尝试。
- **连通性测试**：设置页的“测试当前路由”会经当前生效的线路向 DeepSeek API、阿里云百炼端点发 `HEAD` 请求；任何 HTTP 响应（含 401/404）都算“线路可达”。旧测试结果不会自动清除，注意看时间戳。
- **即时生效且持久化**：前端通过 DSH 的 `configForms` 修改本插件的 `volatile` 配置，后端监听 `loader/volatile-update` 热切换；配置由 DSH 写入本机 profile 的 `cordis.patch.yml`，重启后保留。
- **凭据脱敏**：状态接口和日志中的代理 URL 会把 `user:pass@` 显示为 `***:***@`。自定义 URL 本身会由 DSH 配置表单保存，若包含账号密码，在本机 profile 中是明文，请知悉。

## 关键设计

1. **后端运行时** `lib/runtime.js`：调用官方 `@deepseek-ai/dsh-http-proxy` 导出的 `installProxyFromEnvironment()`。该函数可在已有策略之上再叠一层：安装自定义/直连策略会替换 undici 全局 dispatcher，销毁叠加层会恢复启动器原始策略。所有切换串行执行，定时探测只在可达状态变化时触发重配置。
2. **Host 插件入口** `lib/index.js`：自动定位运行中的 DSH 安装目录里的官方 `schemastery` 与 `dsh-http-proxy`，不复制、不修改应用安装包；注册受 owner 鉴权保护的 `GET/POST /proxy-control/api`，供前端读状态、手动触发测试。定位不要求存在 `DSH_INSTALL_DIR`（该变量只保证存在于 DSH 派生的工具子进程，桌面宿主本身不设置它）：依次尝试 `DSH_INSTALL_DIR`（可选）、`DSH_PRIMARY_RUNTIME`、`process.resourcesPath`、`process.execPath` 同级的 `resources\app\dsh`，以及宿主 `process.argv` 中的真实安装路径。真实 desktop profile 副本（含 Purge、desktop-host，且启动环境无 `DSH_INSTALL_DIR`）已验证可加载。
3. **前端设置页** `lib/client.js`：自包含的 lazy-CJS React 模块（无 JSX 构建依赖），注册 `settings.section` 槽位；使用 DSH 主题变量，跟随明暗主题。
4. **直连启动器** `launcher/launch-deepseek-direct.cmd`：启动 DSH 前清空 `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY/NO_PROXY`（大小写及 `NODE_USE_ENV_PROXY`）。为什么还需要它：Windows 用户环境里持久设置了这些变量，任何新进程默认继承；清掉后 DSH 从源头就是直连，且以后在界面里选 `custom` 时，官方库也会把该自定义策略正确下发给 DSH 派生的子进程（如工具里的 `curl`/`git`/Node）。

> 即使不用直连启动器、仍从旧快捷方式启动，插件的默认 `direct` 也会在 DSH 进程内覆盖模型/网络请求并清掉工具子进程的代理变量。区别只在选择 `custom` 且旧启动环境本身带有代理变量时：子进程可能仍拿到旧启动代理，这种场景请用新启动器。

## 安装

要求：Windows 10/11，已安装 DSH Desktop（本插件针对 `0.3.0-rc.2` 开发；DSH 内部接口变更时可能需要适配）。

```powershell
git clone https://github.com/funw1n/dsh-proxy-control.git
cd dsh-proxy-control
node .\install.mjs --profile desktop
```

也可以下载仓库 ZIP，解压后在该目录执行 `node .\install.mjs --profile desktop`。安装脚本只需要 Node.js 和已安装的 DSH Desktop，不依赖额外的 npm 包。

脚本会：

1. 把 profile 的 `package.json` 与 `cordis.patch.yml` 备份到 `%USERPROFILE%\.dsh\profiles\desktop\.proxy-control-backups\<时间戳>\`；
2. 复制本包到 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-proxy-control`；
3. 把 `dsh-proxy-control` 追加到 profile 的 `dsh.profile.bundles`，由包内 `cordis.patch.yml` 插入 `id: proxy-control` 的默认配置行（`mode: direct`、`proxyUrl: http://127.0.0.1:7877`、`autoFallback: true`）。

创建干净启动快捷方式：

```powershell
powershell -ExecutionPolicy Bypass -File .\launcher\create-shortcut.ps1
```

会在桌面、开始菜单和 `launcher` 目录各建一个 `DeepSeek Harness Direct.lnk`（不影响原快捷方式）。

### 让插件生效

**完全退出 DeepSeek Harness（包括托盘/后台）**，再双击新的 **DeepSeek Harness Direct** 快捷方式启动。重启后打开左下角/侧栏的 **设置**（快捷键 `Ctrl+,`）→ 左侧新增的 **网络代理**。

## 怎么用

界面预览（在隔离测试实例的真实 DSH Web UI 中截取）：

| 初始直连 | 自定义代理生效 |
|---|---|
| ![直连总览](docs/screenshots/01-direct-overview.png) | ![自定义代理生效](docs/screenshots/02-custom-proxy-live.png) |

| 代理不可达自动回退 | 端口恢复自动切回 |
|---|---|
| ![自动回退直连](docs/screenshots/03-auto-fallback.png) | ![自动恢复代理](docs/screenshots/04-auto-recovered.png) |

| 场景 | 选择 |
|---|---|
| 日常使用，不想被 Clash 影响 | **直连**（默认） |
| 想让 DSH 跟着机身的启动环境变量走 | **跟随启动环境**；若用 Direct 快捷方式启动，这里显示“启动环境未设置代理” |
| 明确要让 DSH 走 Clash，但其他程序不受影响 | **自定义 HTTP 代理**，填 `http://127.0.0.1:7877`，点“保存并应用” |
| 选自定义/环境代理后担心 Clash 挂掉 | 保持“代理不可达时自动回退直连”开启 |

设置页顶部的状态卡实时显示当前生效线路：`直连生效中`、`代理生效中`、`已自动回退直连` 或 `配置需修正`。前端约每 0.9 秒同步一次状态；自动回退最多约 3 秒发现代理端口消失，并在端口重新监听后自动切回；它不会挽救已经失败的单个请求，下一次请求即走新线路。

## 验证

离线单元测试（不依赖外部网络）：

```powershell
cd dsh-proxy-control
$env:DSH_INSTALL_DIR="$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\app\dsh\node_modules\@deepseek-ai\dsh"
node .\test\runtime.test.mjs
```

已覆盖：三种模式热切换、带凭据 URL 脱敏、自定义代理宕机自动回退、关闭回退、非法 SOCKS URL 保护性直连、无代理启动环境下子进程环境变量跟随自定义代理、代理掉线后恢复自动切回、测试接口结果。

## 卸载 / 回滚

1. 完全退出 DSH。
2. 删除 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-proxy-control`。
3. 用备份目录里的 `package.json` 覆盖回 `%USERPROFILE%\.dsh\profiles\desktop\package.json`（其中 `dsh.profile.bundles` 与 `dependencies` 会恢复原样）。
4. 若在界面里改过代理配置，profile 的 `cordis.patch.yml` 末尾会多出 `id: proxy-control` 的覆盖项；插件卸载后该行无副作用，可手动删除，或用备份恢复整个文件。
5. 删除桌面/开始菜单的 `DeepSeek Harness Direct.lnk` 即可。

## 已知边界

- 插件安装或修复后必须**完全退出 DSH 再启动**才会重新加载桌面宿主中的 Host 插件；前端页面刷新不会让一个启动时加载失败的插件自动回来。设置里看不到“网络代理”时先确认已完全退出（包括托盘）再打开，并确认桌面/开始菜单用的是 `DeepSeek Harness Direct` 快捷方式或原快捷方式重新启动后的进程。
- 只支持 HTTP(S) 代理；不读取 Windows 系统代理/PAC，不支持 SOCKS。这是上游 `dsh-http-proxy` 的传输能力所限。
- 不安装自定义 CA，不处理需要企业根证书的 TLS 拦截；模型官方端点直连可达，无需 TLS 拦截。
- 自动回退判据是“代理 TCP 端口能否连接”，不是逐请求失败重试；代理端口在但上游出口不通时会判为可达，此时可用“测试当前路由”看出端点不可达。
- 测试目标固定为当前环境中使用的 DeepSeek 与阿里云百炼端点；若以后模型提供方变更，编辑 `lib/runtime.js` 的 `TEST_TARGETS` 即可。
- 应用更新一般不会删除 profile 下的插件；若 DSH 内部包路径/接口变更导致加载失败，先查看 DSH 日志再调整 `lib/index.js` 的动态导入路径。
