# 修复右侧目录区域单击选择

分类：Fix / PATCH。普通单击意外追加多选属于既有选择交互错误；本次恢复单击切换当前项，不增加功能。工作区 `0.22.1`，后台 `0.17.1`，API 和插件保持现有版本。

右侧网格与列表的普通单击只选中当前书签或文件夹，再次单击保持选中。Ctrl / ⌘ 追加或取消选择，Shift 连选，复选框和空白处框选支持多选。现有多选整组拖动保持可用。

## 验证

- 已先复现网格、列表的回归测试失败，修复后后台 26 个测试文件、205 项测试全部通过，TypeScript 与生产构建通过。
- 使用隔离 API 和 Chromium 的真实鼠标操作验证网格、列表：书签与文件夹之间单击切换、多选后普通单击、再次单击保持、Ctrl / ⌘ 切换、Shift 连选、混合复选框、空白取消、框选后单击均通过。
- 真实拖动两条已选书签到文件夹，确认两条都成功移动，网页脚本错误为零。
- 截图：`artifacts/qa/admin-explorer-single-click-0.17.1-20261203.png`。
- 概览页原有未提交修改保留，提交及上线构建均排除该修改。代码仅本地提交，不推送。

## 本机更新

- 功能提交 `9d21fe10421d8d9108fb00c9dd909de15cfe6fc0`；通过已提交源码的独立归档构建并上线 `wotty-bookmark-web:0.17.1-9d21fe1-20261203t060541z`。
- 后台入口 `http://10.126.126.3:32680/categories`；隔离容器和生产全部 6 个静态文件与构建结果哈希一致。
- 仅更新 Web 容器镜像；环境、端口、挂载和重启策略保持一致，API 容器及其他 47 个持续容器 ID 不变。API 直连及代理健康检查均为 `0.8.3`。
- 数据库部署前后只读比对一致：2 个账户、1411 条库节点、21 个会话、15 次迁移；`quick_check=ok`，书签内容 SHA-256 为 `8f782ef089de02381d2515f848d92156df6e64074d0a11152f48d209f90c678c`。
- 配置备份及校验记录：`/mnt/data/docker-migration-uub/deployments/wotty-bookmark-single-click-20261203t060541z/`，目录权限 `700`，文件权限 `600`。临时浏览器、API、构建目录及冒烟容器均已清理。
- 如需回退，仅将 Compose 中 Web image 改回 `wotty-bookmark-web:0.17.0-80d1367-20261201t021432z`，执行 `docker compose -f /mnt/data/docker-migration-uub/compose.yaml -p uub-migrated up -d --no-deps --no-build --pull never wotty-bookmark-web-1`。
