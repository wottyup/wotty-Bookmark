# Ctrl + Shift 与数字小键盘兼容修复

## 需求与分类

用户反馈自定义 `Ctrl + Shift + 数字` 时，主键盘可以打开搜索结果，数字小键盘不能触发。现有实现按数字键码识别小键盘，但直接比较事件的 `shiftKey`；Windows 的 Shift 与 Num Lock 反向输入可能临时取消事件中的 Shift，并将小键盘数字和导航键互换。

本次为修复 / PATCH，恢复已提供的小键盘快捷键能力。工作区 `0.15.0` → `0.15.1`，扩展 `0.9.0` → `0.9.1`。

## 实施步骤

1. 构造 Windows 小键盘事件，先检查旧实现对 Num Lock 开启和关闭时的 Shift 反向输入，以及普通无 Shift 输入的处理。
2. 仅针对 Windows 数字小键盘，结合物理键码、Num Lock 与数字 / 导航键语义恢复有效 Shift 状态；保留其他修饰键、普通数字输入及输入法保护的严格匹配。
3. 增加 1–9 与两种 Num Lock 状态的回归，以及非 Windows、没有 Shift、额外修饰键、输入法等负向覆盖。
4. 更新补丁版本和简要版本历史，执行扩展测试、类型检查及 Chrome / Firefox 构建。
5. 在隔离 Chromium 验证用户的 Ctrl + Shift 组合及 Windows 事件模拟，核对顶部数字与小键盘打开相同结果；记录实体 Windows 键盘未覆盖的限制。
6. 清理临时浏览器、HTTP 服务和配置，完成本地提交。

## 验收要点

- `Ctrl + Shift + 顶部数字` 和 `Ctrl + Shift + 小键盘数字` 映射同一搜索结果。
- Windows 小键盘数字 / 导航键反向输入即使丢失事件 Shift 标志，也能正确识别配置的 Shift。
- 无 Shift 的普通小键盘输入、其他平台和非小键盘键不会获得额外快捷键权限；不放宽 Ctrl、Alt、Meta、输入法及重复输入保护。

## 验证记录

- 修复前新增 12 项回归，其中 10 项失败：旧实现漏掉 Windows 小键盘的 Shift 反向事件，也会把丢失 Shift 标志的事件误认为不含 Shift 的另一组合。
- 修复后仅在 Windows 的 `Numpad1`–`Numpad9` 上，结合数字 / 导航键含义和 Num Lock 状态恢复有效 Shift；主键盘与其他平台继续精确匹配原事件。
- 扩展 18 个测试文件、109 项测试全部通过；TypeScript 检查、Chrome MV3 与 Firefox MV2 生产构建通过，清单版本均为 `0.9.1`。
- 隔离 Chromium 加载正式构建，实际派发 `Ctrl + Shift` 与主键盘 / 小键盘 1、5、9，均打开对应测试书签 URL。
- 浏览器内模拟 Windows 平台与真实 KeyboardEvent 的 Num Lock 标志，验证两种 Num Lock 状态下全部 1–9 的 Shift 反向事件均打开对应 URL；18 个未按 Shift 的普通小键盘事件均未被拦截。重开侧栏仍保留自定义 Ctrl + Shift 配置，收起仍清空搜索，没有页面脚本异常。
- 当前验证环境为 Linux Chromium，Windows 部分使用事件模拟，未连接用户的实体 Windows 键盘；需用户重新加载 `0.9.1` 扩展并刷新网页后实机复核。
- 临时浏览器、HTTP 服务和配置目录均已关闭并删除；验证使用内联脚本，没有留下临时脚本或用户书签数据改动。
