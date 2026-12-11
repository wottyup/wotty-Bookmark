# 安卓 Edge Canary 本地 CRX 安装包

## 需求与依据

现有安卓 Edge 测试产物是 ZIP，手机端不能直接把它作为扩展安装。微软 Edge 扩展仓库的 [Android 开发测试讨论](https://github.com/microsoft/MicrosoftEdge-Extensions/issues/732) 给出了 Edge Canary 的本地 CRX 安装入口：设置 → 关于 → 连点版本号开启开发者菜单 → Extension install by crx。稳定版 Edge 没有同等本地安装入口时，仍需经其支持的扩展分发渠道。

## 分类与版本

修复 / PATCH：补齐已有手机版的可安装测试产物，扩展功能本身不变。工作区 `0.10.0` → `0.10.1`，扩展 `0.4.0` → `0.4.1`。旧 ZIP 和历史版本保留。

## 实施步骤

1. 更新版本号和简短版本记录；在使用说明中区分 Edge Canary 本地测试与稳定版分发。
2. 运行扩展类型检查、测试和 Chromium MV3 生产构建。
3. 在隔离临时目录用 Chromium 将构建目录打包为 CRX，生成新的 `0.4.1` 文件，不覆盖已有包；临时签名私钥不进入仓库或安装包，并在打包后清理。
4. 验证 CRX 格式、内嵌 Manifest 版本和文件清单；说明测试 CRX 的签名密钥不保留，未来测试版本需重新安装。
5. 检查工作区并本地提交；未经明确指令不推送或上架。

## 验收

- 产物可作为 CRX 文件提供给安卓 Edge Canary 的“Extension install by crx”入口。
- 文档说明开启开发者菜单、安装 CRX 和测试书签页的步骤；不把 ZIP 说成 APK 或稳定版可直接安装的包。
- 在安卓 Edge Canary 真机确认 CRX 可安装，扩展入口和手机书签页可打开。

## 手机上安装

1. 在安卓手机安装 **Microsoft Edge Canary**，把最新的 `artifacts/wotty-bookmark-edge-android-canary-0.4.7.crx` 下载或传到手机的“下载”目录。
2. 打开 Edge Canary 的“设置 → 关于”，连续点击版本号，直到出现开发者菜单。
3. 返回设置中的“Developer menu / 开发者菜单”，选择“Extension install by crx”，选中刚才传入的 `.crx` 文件并按提示确认。
4. 在普通网页点右侧悬浮按钮，或从 Edge 的扩展菜单点 `wotty bookmark sidebar`。它会在网页内打开约 60% 屏高的书签面板；右上角 ×、悬浮按钮或面板外区域均可关闭。浏览器内部页无法注入时会打开独立标签页。首次使用云端书签时，在面板中连接服务器。

上述路径来自微软扩展仓库的 Android 开发测试讨论，菜单名称可能随 Canary 版本与系统语言变化。如果当前手机只有稳定版 Edge 且没有 CRX 导入入口，不能直接安装本地 ZIP 或 CRX；需要等待扩展进入它支持的手机扩展分发渠道。

## 本次结果与限制

- `0.4.7` 缩小了安卓网页悬浮按钮的可见圆形和图标，点按与拖动区域保留原尺寸；已在 Edge Canary 真机安装并验证。测试记录见 `2026-11-03-edge-android-floating-button-size.md`，CRX SHA-256 为 `0ffcb327d13acca3371da44b62f76c26d4633c45b40522173baed0876f8b6351`，旧包继续保留。
- `0.4.6` 让悬浮书签面板跟随按钮纵向移动，在屏幕顶端和底端分别向下、向上展开；安卓云端入口不再自动唤起键盘。测试记录见 `2026-11-03-edge-android-panel-follow-toggle.md`。最终 CRX SHA-256 为 `369445afaee4721ce5198ce05ded19000f352e62c03cbe9a3261d4a0f9291272`，旧包继续保留。
- 2026-11-03 已在 Android 16 真机的 Edge Canary 导入 `0.4.6`，普通网页验证了顶部、中间、底部的面板位置及云端弹窗不自动弹出键盘。具体结果与已知遮挡见上述测试记录。
- `0.4.5` 压紧悬浮面板中的服务器连接弹窗，完整操作按钮在短视口中保持可见；测试记录见 `2026-11-03-edge-android-connection-modal-compact.md`。最终 CRX SHA-256 为 `bcde5304cc7e87b897c9215fd5907749da37c8ea9f168b731389daa084a24939`，旧包继续保留。
- `0.4.4` 将普通网页的书签入口改为悬浮面板，收紧按钮和书签列表；测试记录见 `2026-11-03-edge-android-floating-bookmark-panel.md`。
- `0.4.4` 最终 CRX 与 `0.4.4-dev.1` 内部测试包分别保留；使用同一仓库外签名密钥，最终包 SHA-256 为 `7ca2817926826c2365adb88a6a8b4fe64e14bc93ddc552f90675163fef9e404c`。
- 2026-11-03 在同一台 Android 16 真机的 Edge Canary 安装 `0.4.3` 成功，普通网页悬浮入口打开新版书签页；旧版 `0.4.1`、`0.4.2` 已停用并保留本机数据。新版书签页的布局检查记录见 `2026-11-03-edge-android-compact-bookmark-page.md`。
- `0.4.3` 缩短了手机书签页的顶部、快速收藏区和空状态；它仍无法原位升级 `0.4.2`。从 `0.4.3` 开始，本机测试签名密钥保存在仓库外，供后续 Canary 测试包沿用；不要删除旧版以免丢失旧版本机配置。
- `0.4.2` 恢复了普通网页的手机悬浮入口；以下 `0.4.1` 校验记录保留作为历史安装记录。两个 CRX 使用不同的临时签名密钥，不能原位升级。
- 类型检查、45 项扩展测试和 Chromium MV3 生产构建通过。
- 新文件 `artifacts/wotty-bookmark-edge-android-canary-0.4.1.crx` 为 CRX3，内含 9 个文件；Manifest 版本为 `0.4.1`，文件内容逐个 SHA-256 与构建目录一致。CRX SHA-256：`59ca08feb075c293427aca0b7a8403813b30c2b2ae88d86347746a1d2b3e27b3`。
- 打包时临时生成的签名私钥已清理。未来测试包不能以相同扩展 ID 原位升级，需重新安装并重配本机扩展连接；云端书签仍在服务器上。
- 2026-11-03 在 Android 16 真机安装 Edge Canary `158.0.4369.0`，通过“设置 → 关于”连点版本号开启 Developer options，在其中找到 `Extension install by crx`。同机 Edge 稳定版 `153.0.4234.49` 的开发者选项中没有该入口。
- Canary APK 为 `com.microsoft.emmx.canary` 的 arm64 版本，来自 APKPure 下载接口，SHA-256 为 `7a654578f4813b27fd31d83831bc559b03ad4148612ff5de4f80fbd41e97de41`；APK 签名证书 SHA-256 为 `01e1999710a82c2749b4d50c445dc85d670b6136089d0a766a73827c82a1eac9`，与 [APKMirror 同版本记录](https://www.apkmirror.com/apk/microsoft-corporation/microsoft-edge-canary/microsoft-edge-canary-158-0-4369-0-release/)一致。首次 ADB 流式安装失败，改用 `adb install --no-streaming` 成功。
- 将 CRX 放入手机“下载”目录并核对 SHA-256 后，在 Canary 中选中该文件、确认权限，扩展成功添加且自动打开手机书签页；切换到“本地”后书签界面完成加载，没有显示读取错误。云端连接需用户在手机上使用实际服务器设备码测试。
