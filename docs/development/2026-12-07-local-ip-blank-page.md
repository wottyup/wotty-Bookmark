# 修复本机 IP 入口显示空白

分类：Fix / PATCH（部署配置修复）。恢复现有管理后台的本机访问入口，应用镜像和产品版本保持原版本。

## 原因

`http://10.126.126.3:32680/` 返回 HTTP 200，但响应正文为 0 字节。Web 容器运行正常，直连 API 健康检查正常；同一端口携带 `Host: book.sevencn.com` 时能够返回完整页面。

当前 Web 容器环境配置为 `BOOKMARK_VAULT_DOMAIN=http://book.sevencn.com`。Caddy 站点只匹配该域名，本机 IP 请求未命中任何站点处理器，因此返回空响应。不是前端脚本加载后的渲染错误。

## 修复

本机挂载的 Caddyfile 地址列表补入 `http://10.126.126.3`，与既有域名共用原静态页面、API、WebDAV 和健康检查路由。先验证候选配置及解析后的主机匹配范围，再原位更新挂载文件、执行 Caddy 热加载。实际监听仍为容器内 `:80`，宿主入口仍为 `10.126.126.3:32680`。

修复保存在挂载源文件中，容器重启后仍会读取。后续更新本机 Web 部署时，保留上述本机地址与公网域名两个匹配项；不要仅从生产域名配置生成本机 Caddyfile。

配置原件、候选配置、容器基线和 HTTP 验收记录保存在受限目录 `/mnt/data/docker-migration-uub/deployments/wotty-bookmark-local-ip-20261207t032627z/`，目录权限 `700`、文件权限 `600`。实际挂载源为 `/mnt/data/docker-migration-uub/deployments/wotty-bookmark-global-icons-20261205t065414z/Caddyfile`。回退时将备份 `Caddyfile.before` 的内容原位写回挂载源，再执行 `docker exec bookmark-web-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`。

## 验证

- Caddy 候选配置验证通过；实际解析主机为 `book.sevencn.com` 与 `10.126.126.3`，监听端口保持 `:80`。
- 本机 `/`、`/login`、`/categories` 均返回 HTTP 200 和 553 字节 HTML。
- 页面引用的 JS、CSS、站点图标均返回 HTTP 200，内容逐字节匹配容器文件。
- 本机代理 `/health/live` 返回 API `0.8.3` 的健康 JSON；未登录 `/api/v1/me` 正确返回 HTTP 401 JSON。
- 公网 `https://book.sevencn.com/` 及使用公网 Host 的本机请求仍返回同一页面。
- 实际 Chromium 验证本机入口能显示登录表单，输入可用、刷新正常，无页面脚本错误或失败请求；未提交登录或写入业务数据，测试浏览器已关闭。
- Web 与 API 容器 ID、镜像及启动时间均与修复前一致，未重建或重启。后台仍运行 `0.17.3`。保留原有后台概览页未提交修改。
- 本次没有创建测试服务或一次性脚本；容器内临时候选配置已删除，仅保留配置备份及验收记录。

截图：[恢复后的本机登录页](../../artifacts/qa/local-ip-login-restored-20261207.png)。
