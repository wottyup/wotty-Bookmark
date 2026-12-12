# WOTTY BOOKMARK

自部署书签管理服务。管理后台和浏览器侧边栏直接访问同一份服务器书签库，通过一次性连接码接入不同浏览器。

## 当前进度

- 管理后台、服务器书签库、连接码和设备管理：已实现。
- Rust API 健康检查和 SQLite 迁移：已实现。
- 书签导入导出、回收站、服务器备份与还原：已实现。
- 书签侧边栏扩展 Chrome 构建：已实现；Firefox 适配和跨浏览器验收：待完成。

## 本地启动开发服务

需要先安装 Node.js、pnpm 和 **Rust 1.88 或更新版本（包含 Cargo）**。可执行 `rustc --version` 检查当前编译器；`pnpm dev` 也会在启动服务前检查 Rust 环境。

在仓库根目录执行：

```bash
pnpm install
pnpm dev
```

按 `Ctrl+C` 会同时停止 Rust API 和管理后台，不会自动打开浏览器。

首次启动可能需要编译 Rust 依赖。`pnpm dev` 会等待 API 健康检查通过，再自动启动管理后台；终端出现 `[dev] API 已就绪，正在启动管理后台。` 后即可访问页面。

默认启动本地 Rust API 和网站：

- [网站首页](http://localhost:56993/) 可体验书签侧边栏和查看安装指南，已登录时直接进入管理后台。随时可通过 [/welcome](http://localhost:56993/welcome) 打开产品介绍页。
- 管理后台：http://localhost:56993/login
- 局域网管理后台：`http://<本机局域网 IP>:56993/login`（例如 `http://192.168.15.22:56993/login`）
- 侧边栏插件：桌面网页右侧边缘按钮常驻显示，点击后打开悬浮书签侧栏；鼠标停在侧栏内保持展开，移出后连续 3 秒无侧栏操作才自动收起，移回立即取消倒计时。扩展工具栏图标也可切换侧栏；页面布局不受影响。安卓 Edge 在普通网页点右侧悬浮按钮可打开书签面板；无法注入的网页可从扩展菜单打开独立书签页。
- 云端书签按服务器账户保存在浏览器本地；新网页打开侧栏时先显示已缓存的书签，同时在后台读取最新数据。浏览器来源直接读取浏览器原生书签。
- 搜索结果前 9 项显示编号；光标在搜索框内时，按 `Alt + Shift + 1–9` 直接在新标签页打开对应书签。点击搜索框右侧的键盘图标可自定义 Ctrl、Alt、Shift、⌘ / Win 组合，保存到当前设备；收起侧栏会清空搜索词。
- 桌面 Chrome/Edge：从 [Releases](https://github.com/wottyup/wotty-Bookmark/releases) 下载并解压插件 ZIP，在扩展管理页开启开发者模式，选择“加载已解压的扩展”，指向解压后包含 `manifest.json` 的目录。也可在仓库根目录执行 `pnpm build:sidebar`，加载 `apps/sidebar-extension/.output/chrome-mv3`。更新后点击扩展的“重新加载”并刷新已打开的网页；只保留一个启用的版本，避免仍在使用旧侧栏。
- 安卓 Edge Canary 可使用本地另行打包的 CRX 测试包安装：在“设置 → 关于”连续点击版本号开启开发者菜单，再选择“Extension install by crx”。普通网页的悬浮按钮会打开书签面板。稳定版 Edge 若没有此入口，需通过其支持的扩展分发渠道安装。CRX 不是 APK。历史测试包保留在本地，不随源码上传。
- Rust API：http://127.0.0.1:26626/

本次目录结构更新需要同时更新管理后台、API 和侧栏扩展。新版 API 启动时会自动复用或创建收藏夹栏，并将外层独立书签及普通文件夹归入其中；已有“其他收藏夹”等系统目录保留同级，节点 ID 和子目录保持不变。之后默认收藏、导入和恢复均使用实际文件夹，不再显示额外“根目录”。

管理后台会监听所有网络接口，并通过开发代理访问仅监听本机的 Rust API；局域网设备无需直接访问 API 端口。

需要开发侧边栏时另开终端执行：

```bash
pnpm dev:sidebar
```

SQLite 数据库默认保存在 `data/bookmark-vault.sqlite`，不需要单独安装或启动数据库服务。

源码仓库保留源文件、依赖锁文件、配置模板以及使用、部署、更新和隐私说明。内部开发计划、工作记录、依赖目录、编译输出、`artifacts/` 安装包与截图、`data/` 运行数据、私有环境配置及密钥均由 `.gitignore` 排除，仅保存在本地。

## Docker / GitHub 镜像部署

仓库的 GitHub Actions 会在 `main` 分支或版本标签推送后自动测试并发布 GHCR 镜像：

- `ghcr.io/wottyup/wotty-bookmark-api:latest`
- `ghcr.io/wottyup/wotty-bookmark-web:latest`

生产部署不需要在服务器安装 Rust、Node.js 或先构建前端。复制 `infra/.env.example` 为私有 `.env`，设置正式域名、CORS 和 `GHCR_NAMESPACE`，然后执行：

```bash
docker compose --env-file infra/.env \
  -f infra/docker-compose.yml \
  -f infra/docker-compose.production.yml pull
docker compose --env-file infra/.env \
  -f infra/docker-compose.yml \
  -f infra/docker-compose.production.yml up -d
```

数据库、书签数据和历史上传文件仍保存在 `bookmark-data` Docker 卷中；Caddy 证书保存在 `caddy-data` / `caddy-config` 卷中。镜像只包含程序和管理后台，不包含你的运行时数据库数据。详细步骤见 [`infra/docs/deployment-recovery.md`](infra/docs/deployment-recovery.md)。

只预览产品首页和后台界面时，可在仓库根目录执行 `pnpm dev:frontend` 或 `pnpm dev:admin`。首页演示使用示例书签，刷新页面即可重置。

## 管理后台工作台

后台支持可折叠导航、全局命令搜索和快捷新建；折叠状态保存在当前浏览器。概览展示服务器书签、文件夹与网站统计，并提供收藏分布和常用入口。

- `Ctrl / ⌘ + K` 或 `/`：搜索书签、文件夹、页面和快捷操作；方向键选择，Enter 打开，Escape 关闭。
- `N`：新建书签；`?`：查看快捷键。输入文字或操作弹窗时，单键快捷操作暂停。
- 书签库支持文件夹及子文件夹筛选、名称或网站排序，以及批量移动、删除和撤回。显示排序不修改服务器保存的顺序。
- 手机分类管理可在书签列表和文件夹浏览之间切换；勾选后使用移动菜单完成归类。

## 本地启动管理后台

在仓库根目录执行：

```bash
pnpm install
pnpm --filter @bookmark-vault/admin-web dev
```

Rust API（仅需单独调试后端时，同样在仓库根目录执行，以使用同一份 `data` 数据）：

```bash
cargo run --locked --manifest-path services/api/Cargo.toml
```

### 管理后台出现 ECONNREFUSED 127.0.0.1:26626

这表示前端已经启动，但 API 未监听默认端口。`pnpm dev` 会等待 API 就绪后再启动前端；如果仍看到此错误，先查看同一终端更早的 Cargo/API 错误，确认 API 是否在启动后退出。若提示 Rust 版本过低，可使用 rustup 在仓库根目录执行：

```bash
rustup update stable
rustup override set stable
```

这只为当前项目选择新的工具链，不会修改其他项目的默认版本。随后按 `Ctrl+C` 停止旧开发服务，再执行 `pnpm dev`。只执行 `pnpm dev:frontend` 或 `pnpm dev:admin` 不会启动 API。

API 就绪后，`http://localhost:56993/health/live` 应返回 `status: "ok"`，表示管理后台代理也已连通。

## 安全边界

为每个浏览器生成独立的一次性连接码；兑换后使用连接令牌访问服务器书签库。连接码只能使用一次，失效设备可在管理后台撤销。生产环境应启用 HTTPS，并妥善保存登录密码、连接令牌和完整备份归档。

完整服务器备份包含账号、书签、历史上传文件和恢复所需的主密钥。服务器主密钥优先从 `BOOKMARK_VAULT_MASTER_KEY` 读取（32 字节标准 Base64）；未配置时在 `data/server-master.key` 自动生成。迁移和恢复时应连同数据库一起保存，避免既有归档无法恢复。
