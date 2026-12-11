# 侧栏列表滚动性能优化

分类：Fix / PATCH（滚动体验修复）。工作区 `0.24.4-dev.9`、插件 `0.12.4-dev.9`。

将滚动位置与可视区域测量移入虚拟书签列表，合并滚动帧更新，避免每次滚动都重绘整个侧栏。书签行和搜索结果行复用已有渲染结果；回到顶部按钮只在显示状态变化时更新。搜索结果从空列表变为有结果时会重新绑定滚动测量。

## 验证

- 侧栏 TypeScript 类型检查通过。
- Chrome/Edge 与 Firefox 生产构建通过；构建输出仍提示侧栏主代码块超过 500 kB。
- 两个 ZIP 均有 12 个文件，完整性检查通过，清单版本为 `0.12.4`，所有文件与对应生产构建逐字节一致。
- 未运行测试。

## 安装包

| 浏览器 | 安装包 | SHA256 |
| --- | --- | --- |
| Chrome / Edge | [wotty-bookmark-chrome-0.12.4-dev.9-20261207.zip](../../artifacts/wotty-bookmark-chrome-0.12.4-dev.9-20261207.zip) | `1c37c6228731da226a701f5cabb698b287d660d6b437703466b639e7f46aa087` |
| Firefox | [wotty-bookmark-firefox-0.12.4-dev.9-20261207.zip](../../artifacts/wotty-bookmark-firefox-0.12.4-dev.9-20261207.zip) | `79c32cd5706646dbc68a0b7ed55e3447249e00e17638a82aa1bdc70d04c4fdec` |
