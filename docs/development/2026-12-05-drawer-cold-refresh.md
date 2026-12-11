# 修复刷新网页时侧栏加载层覆盖全屏

分类：Fix / PATCH。修复现有悬浮抽屉的初始化显示错误。工作区 `0.24.4-dev.4`、插件 `0.12.4-dev.4`。

冷启动时，侧栏面板先挂到全屏宿主，再等首次使用或预加载时移入 Drawer。旧初始化只设置 `aria-hidden` 和禁止指针事件，这些不会隐藏内容，导致面板与加载提示按整个视口绘制。在真实 Chromium 中复现：未打开抽屉时面板仍是 `display:block`，占据 1280 × 800 px。

桌面与手机的临时面板初始化为原生隐藏状态，宿主默认收起；只有面板放进已挂载的抽屉容器后才解除隐藏。组件加载等待或失败时，临时面板持续隐藏，预加载由关闭的 Drawer 保持屏外状态。保留既有打开动画、退出距离、宽度记忆、书签页状态和收藏目录右键新增子文件夹。

## 验证

- 插件 31 个文件、204 项测试、类型检查、Chrome 和 Firefox 构建全部通过。依赖未修改，保留既有主脚本体积提示。
- Chromium 通过开发者协议检查封闭 ShadowRoot：首次刷新未打开抽屉时面板 `hidden:true`、`display:none`，宽高均为 0，网页正常显示和点击。
- 模拟 Drawer 组件延迟加载：等待期间网页可见且可点击，组件就绪后面板只出现在右侧抽屉中。
- 打开、关闭、再打开保持 iframe 不重载；刷新后连续 40 帧检查默认收起与预加载过程，均未绘制面板。预加载完成后点击打开正常。
- 模拟组件加载失败：网页保持可见，恢复加载后再次点击能正常打开。
- Android 用户代理移动端仿真验证冷启动、打开、关闭和刷新，未出现全屏占位层；页面脚本错误为 0。Firefox 验证构建，运行时仍需实际安装体验。
- 两份 ZIP 各 12 个文件，完整性通过，全部文件与对应构建结果逐字节一致。Chrome manifest 数值版本 `0.12.4`、显示版本 `0.12.4-dev.4`；Firefox 仅保留数值版本，测试阶段由包名标识。历史包保留。
- 原有后台概览页未提交布局保持完整。临时浏览器、模拟服务器和配置目录已清理，仅本地提交。

截图：[修复前](../../artifacts/qa/drawer-cold-refresh-before-0.12.4-dev.4-20261205.png)、[修复后](../../artifacts/qa/drawer-cold-refresh-after-0.12.4-dev.4-20261205.png)、[预加载后](../../artifacts/qa/drawer-prewarm-refresh-0.12.4-dev.4-20261205.png)、[手机刷新](../../artifacts/qa/drawer-cold-refresh-mobile-0.12.4-dev.4-20261205.png)。

## 修复包

| 浏览器 | 安装包 | SHA256 |
| --- | --- | --- |
| Chrome / Edge | [wotty-bookmark-chrome-0.12.4-dev.4-20261205.zip](../../artifacts/wotty-bookmark-chrome-0.12.4-dev.4-20261205.zip) | `c6b60d1c6b0b9d6ec29317ea9dc6b735d67a8d188fea1de257ae583364de8bf7` |
| Firefox | [wotty-bookmark-firefox-0.12.4-dev.4-20261205.zip](../../artifacts/wotty-bookmark-firefox-0.12.4-dev.4-20261205.zip) | `0af85067e1274dd1f0f27998c355d669593922d451164416b1948cb3f8980686` |

将新包解压到原插件加载目录，在扩展管理页面重新加载插件，再刷新网页。
