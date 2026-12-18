# tinytab-sync-server

TinyTab「自建服务」同步方式的后端：**Node 22 + Express + SQLite**，账号密码登录，给扩展签发 Bearer token，按 `rev` 乐观锁保存每个用户的整份 `tinytab.config`。

**不开放自助注册**：账号只能由管理员（你自己）在服务端用命令行创建；用户登录后可以在扩展里修改自己的密码。

## 要求

- Node ≥ 22.5（使用内置 `node:sqlite`，**不需要**编译原生模块）
- 唯一生产依赖：`express`

## 本地运行

```powershell
cd sync-server
npm install
npm start                                   # 默认 http://localhost:8787，首次启动自动建 data/sync.db
npm run user:add -- alice 你的密码          # 管理员创建账号（不写密码则交互输入，回显隐藏）
npm run user:list                           # 列出全部账号
npm run user:passwd -- alice 新密码         # 管理员重置密码（该账号所有已登录设备立即下线）
npm test                                    # 7 项接口测试（登录/改密/重置/限流/同步乐观锁/参数校验）
```

可选：`Copy-Item .env.example .env` 后修改 `PORT`、`DB_PATH`。

然后在扩展里：**设置 → 同步 → 自建服务**，服务地址填 `http://localhost:8787`，填管理员给你的用户名和密码点「登录」即可。扩展会按该域名申请一次 host 权限。

## 账号管理（只能在本机执行）

| 命令 | 作用 |
|---|---|
| `npm run user:add -- <用户名> [密码]` | 创建账号；用户名 2–32 位（字母/数字/中文/`_ . -`，忽略大小写唯一），密码 6–128 位；不写密码会提示输入两次 |
| `npm run user:passwd -- <用户名> [密码]` | 管理员重置密码：更新哈希并删除该账号所有 token（所有设备需重新登录） |
| `npm run user:list` | 列出账号 id、用户名、创建时间 |

等价于 `node --disable-warning=ExperimentalWarning --env-file-if-exists=.env src/cli.js <adduser|passwd|list> ...`，会按 `.env` / 环境变量里的 `DB_PATH` 找到同一个数据库。生产环境建议直接登录服务器在 `sync-server` 目录执行；不需要开放任何注册接口。

## 配置（.env）

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `8787` | 监听端口 |
| `DB_PATH` | `./data/sync.db` | SQLite 文件路径（相对 `sync-server` 目录），WAL 模式 |

## 接口

统一 JSON；除登录与 healthz 外都需要请求头 `Authorization: Bearer <token>`。CORS 允许任意 origin（方便扩展页面跨域）。**没有** `/api/auth/register`（请求会得到 404）。

| 方法 & 路径 | 请求体 | 响应 |
|---|---|---|
| `POST /api/auth/login` | `{username, password}` | `200 {token, user:{id, username}}`；账号或密码错 `401 {error:'invalid_credentials'}`；格式不合规 `400`；同一 IP+用户名 10 分钟内失败 10 次 `429 {error:'too_many_attempts'}` |
| `POST /api/auth/password` | `{oldPassword, newPassword}`（需 Bearer） | `200 {ok:true}`：更新密码哈希，并吊销该账号**其它设备**的 token（当前设备 token 保留）；原密码错 `401 {error:'invalid_old_password'}`；新密码不合规 `400 {error:'invalid_password'}`；新旧相同 `400 {error:'same_password'}`；连续填错原密码同样触发 429 |
| `POST /api/auth/logout` | —（需 Bearer） | `{ok:true}`，吊销当前 token（其它设备 token 不受影响） |
| `GET /api/me` | —（需 Bearer） | `{user:{id, username}, rev, updatedAt}` |
| `GET /api/sync` | —（需 Bearer） | `{rev, updatedAt, data}`；响应头 `ETag: "rev-N"`，请求带 `If-None-Match` 且匹配时 `304`；新账号 `rev=0, data={}` |
| `PUT /api/sync` | `{baseRev, data}`（需 Bearer） | `baseRev === 当前 rev` → 写入并 `rev+1`，`200 {rev, updatedAt}`；否则 `409 {conflict:true, rev, updatedAt, data}`（带回最新文档，供客户端按 `updatedAt` 决出胜负后重试）；请求体上限 512KB，超限 `413` |
| `GET /healthz` | — | `{ok:true, name:'tinytab-sync'}` |

安全实现细节：

- 密码用 `crypto.scryptSync` + 16 字节随机盐哈希存储（`scrypt:盐:哈希`），比对用 `timingSafeEqual`
- token 是 32 字节随机值（base64url），库里只存 `sha256(token)`；退出登录 / 修改密码 / 管理员重置密码都会删掉对应的 token 行
- 同步写入在 `BEGIN IMMEDIATE` 事务里比较 `baseRev` 并更新，避免并发覆盖
- 登录与改密的失败计数按 `IP + 用户名` 放在内存里（10 分钟窗口，重启清零）

## 公网部署

扩展在 `chrome-extension://` 下访问 `https://` 之外的后端会被拦（http 仅 `localhost` 可用），所以公网部署必须加 HTTPS 反代。反代记得保留 `Authorization`、`If-None-Match`、`ETag`。

Caddy（自动 HTTPS，最省事）：

```caddyfile
sync.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Nginx：

```nginx
server {
    listen 443 ssl http2;
    server_name sync.example.com;
    # ssl_certificate / ssl_certificate_key 略
    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_pass_request_headers on;
    }
}
```

进程守护（systemd 示例 `/etc/systemd/system/tinytab-sync.service`）：

```ini
[Unit]
Description=TinyTab sync server
After=network.target

[Service]
WorkingDirectory=/opt/tinytab-chrome/sync-server
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning src/server.js
Environment=PORT=8787
Environment=DB_PATH=/var/lib/tinytab-sync/sync.db
Restart=always
User=tinytab

[Install]
WantedBy=multi-user.target
```

备份：直接拷 `sync.db`（以及运行中的 `sync.db-wal`、`sync.db-shm`），或停服后拷贝。

## 安全提醒

- 账号只能通过服务器上的 CLI 创建，公网暴露的 HTTP 接口没有任何注册/建号能力；请保管好服务器登录权限和 `sync.db`
- token 不过期，泄露即等同登录态；在扩展里点「退出登录」或「修改密码」会吊销；忘了密码在服务端执行 `npm run user:passwd -- <用户名> <新密码>`
- 数据库里保存了用户配置的整份 JSON（可能包含书签标题、内网地址等），请自行做好主机与备份文件的访问控制
- 旧版本（带自助注册 / 微信扫码 / 开发模拟登录）建的 `sync.db` 若结构不兼容，`migrateLegacy()` 会自动重建 `users` / `tokens` / `sync_docs` 三张表（开发期测试数据会被清掉）