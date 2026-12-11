# 黑色主题文件夹行底色调整

分类：Fix / PATCH（配色优化）。工作区 `0.24.4-dev.8`、插件 `0.12.4-dev.8`。

按用户补充要求，将黑色主题文件夹行底色与按钮统一为 `#2c2c2e`，覆盖根目录、嵌套目录和选中目录。悬停底色使用 `#3a3a3c`，选中目录保留边框提示。

## 验证

- Chrome 和 Firefox 构建通过；依赖未修改，保留既有的大体积主脚本提示。
- Chromium 实际扩展验证桌面与 Android 用户代理手机仿真：展开后各层文件夹行底色均为 `rgb(44, 44, 46)`，按钮底色一致。
- 检查嵌套目录悬停为 `rgb(58, 58, 60)`，右键选中后保留指定底色和选中边框；白色主题目录仍使用原配色，切回黑色后恢复指定底色。页面脚本错误为 0。
- 测试采用独立浏览器配置和临时示例书签，浏览器、HTTP 服务与临时配置目录均已清理。
- 两份 ZIP 各 12 个文件，完整性通过，全部内容与对应构建逐字节一致；Chrome 显示版本为 `0.12.4-dev.8`、浏览器数值版本为 `0.12.4`。Firefox 运行时尚未实机验证，历史包保留。

截图：[桌面文件夹](../../artifacts/qa/dark-folders-desktop-0.12.4-dev.8-20261207.png)、[手机文件夹](../../artifacts/qa/dark-folders-mobile-0.12.4-dev.8-20261207.png)。

## 安装包

| 浏览器 | 安装包 | SHA256 |
| --- | --- | --- |
| Chrome / Edge | [wotty-bookmark-chrome-0.12.4-dev.8-20261207.zip](../../artifacts/wotty-bookmark-chrome-0.12.4-dev.8-20261207.zip) | `2afae8ffe47d0572d5a3998ff6e2381435759d454367bef236d4124737fed241` |
| Firefox | [wotty-bookmark-firefox-0.12.4-dev.8-20261207.zip](../../artifacts/wotty-bookmark-firefox-0.12.4-dev.8-20261207.zip) | `d000f7f3e1eba6aa3807357c9d3907b2f48941a025a15a6f96d03a2adaad30e5` |

解压到原插件加载目录，在扩展管理页面重新加载插件，再刷新网页。
