# 小签 TinyTab

极简导航新标签页 Chrome 扩展。图标网格 + 分组 + 搜索 + 自由布局 + 图标定制 + 书签导入 + 小组件 + 壁纸库（含本地图片/视频上传）+ 跨设备同步（WebDAV 或自建 Node + SQLite 服务），无框架、无构建，扩展本身无后端。

当前版本：`0.4.6`（翻译组件留白与间距优化）

## 安装

1. `chrome://extensions` → 打开右上角「开发者模式」
2. 点「加载已解压的扩展程序」，选择本目录（含 `manifest.json` 的那一层）
3. 新开标签页即生效；已开着的标签页需要刷新

> 为什么不是 `.crx`：Chrome 已禁止非商店来源的 crx 直接安装，本地自用统一走「加载已解压」。`dist/tinytab-0.4.6.zip` 就是可直接解压后加载的离线包。

## 权限与网络

| 权限 | 用途 |
|---|---|
| `storage` | 存配置（`tinytab.config`）、同步凭证（`tinytab.dav` WebDAV 凭证、`tinytab.backend` 自建服务 token、`tinytab.syncMode` 当前同步方式）、搜索历史（`tinytab.history`）、待添加队列（`tinytab.pending`） |
| `favicon` | 走浏览器本地图标缓存渲染站点图标，不联网抓站 |
| `bookmarks` | 「书签管理」应用读写 Chrome 书签，以及 `Alt+C` 全局查找包含 Chrome 书签 |
| `contextMenus` | 页面右键「添加此页到 TinyTab」、链接右键「添加此链接到 TinyTab」 |
| `activeTab` + `scripting` | 点扩展工具栏图标时临时读取当前页 URL 与标题，一键添加（不申请 `tabs`） |
| `alarms` | 壁纸自动切换的周期任务 |
| `unlimitedStorage` | 保存本地壁纸 IndexedDB（图片/视频）、上传图标 dataURL、壁纸收藏、组件缓存等较大数据 |
| `omnibox`（非权限字段） | 地址栏关键字 `tt` 搜索链接与文件夹子项，`q:` 前缀走必应 |
| `optional_host_permissions: <all_urls>` | **不默认授予**；设置 → 同步里保存 WebDAV 连接或登录自建服务时按对应服务器域名单独申请，设置 → 实验功能也可手动申请全站权限，可随时在扩展详情撤销 |

`host_permissions` 逐项对应功能（默认配置首屏不请求，只有用到对应组件 / 壁纸 / 联想 / 同步时才访问）：

| 域名 | 用途 |
|---|---|
| `api.github.com` | deepin 壁纸仓库元数据（GitHub API，不是 Gist） |
| `www.baidu.com`、`cn.bing.com` | 搜索联想（默认关闭）与地址栏 `q:` 必应 |
| `api.open-meteo.com`、`geocoding-api.open-meteo.com` | 天气组件（无需密钥） |
| `top.baidu.com`、`www.toutiao.com` | 热搜组件（实测可用的两个源） |
| `open.er-api.com` | 汇率组件 |
| `api.mymemory.translated.net` | 快捷翻译与翻译组件 |
| `v1.hitokoto.cn` | 每日一言 |
| `open.iciba.com` | 每日英语 |
| `push2.eastmoney.com` | 股市组件 |
| `speed.cloudflare.com` | 网速测试 |
| `picsum.photos` | Unsplash 图库壁纸源（替代已不可用的官方 napi） |
| `raw.githubusercontent.com` | deepin 壁纸仓库图片 |
| `wallhaven.cc` | Wallhaven 壁纸源（当前网络可能超时） |

没有埋点、没有第三方 SDK、没有内置账号体系。后台 Service Worker（`js/background.js`）负责：右键菜单、工具栏一键添加、地址栏 `tt`、壁纸自动切换定时。所有数据都保存在本机、你自己的 WebDAV 目录，或你自己部署的 `sync-server/`（账号密码只保存在你自建的 SQLite 里）。

## 交互

| 操作 | 说明 |
|---|---|
| 左键图标 | 按「设置 → 行为 → 链接打开方式」打开（默认当前标签页）；文件夹子项、快速查找、热搜与翻译网页链接同样遵循该设置 |
| Ctrl / ⌘ + 单击、中键 | 始终新标签页打开 |
| 右键图标 | 编辑 / 复制链接 / 收进文件夹… / 删除（打开、图标重取、上下移等已有其它入口，不再重复放入菜单） |
| 右键分组 | 重命名 / 左移右移分组 / 清空分组 / 删除分组（「常用」不可删） |
| 右键空白处 | 只保留创建类入口：添加链接 / 添加组件… / 新建文件夹（其余入口在顶栏或设置抽屉） |
| 点击文件夹 | 展开弹层，可直接打开子链接或点「释放」放回桌面；拖图标到文件夹可收进；右键文件夹可重命名 / 释放全部 / 删除 |
| 右键组件头部（或尺寸按钮） | 弹窗放大、尺寸（小/中/大）、锁定 / 解锁、清空内容、删除组件；组件头部也提供 ⤢ 弹窗放大按钮，双击头部同样打开 |
| 侧边栏 | 左侧竖排分组（iTab 风格：圆角图标 + 小字标签常显），点击切换；有侧边栏时隐藏首页横向分组条，设置里可关闭、开启自动隐藏、开启随壁纸主色 |
| 拖动图标（流式） | 自动挤位排序；拖到分组标签上即移动到该分组 |
| 拖动图标（自由） | 落到指针所在格并高亮落点；目标格被占则与占位项交换或就近找空位；组件仅头部可拖 |
| 页面空白处滚轮 / 触控板上下滑 | 上一组 / 下一组；设置里可关闭循环 |
| `/` | 聚焦搜索框 |
| 搜索框内 `Tab` / `Shift+Tab` | 轮换搜索引擎 |
| 搜索框 `↑` `↓` `Enter` `Esc` | 在建议/历史/译文行里选、执行、关闭面板 |
| `Ctrl / ⌘ + F` 或 `Alt+C` | 全局查找（名称 / 网址 / 分组 / 拼音 / 文件夹子项 / Chrome 书签） |
| `[` / `]` | 切到上一组 / 下一组 |
| `,` | 打开设置 |
| `N` | 添加链接 |
| `Esc` | 依次关闭弹窗 / 菜单 / 搜索面板 / 全局查找 / 书签管理 / 壁纸库 / 组件商城 / 文件夹弹层 / 设置抽屉 / 退出极简 |

### 搜索框

- **网址**：`github.com`、`localhost:5173`、`192.168.1.3:8080` 识别为「打开 网址」
- **算式**（D8）：`12*3+4`、`sqrt(16)+2^3`、`(1+2)*3/4`、`2^10`、`10%3`，支持 `sqrt sin cos tan log ln abs round floor ceil` 与 `pi` / `e`，回车复制结果
- **快捷翻译**（D6/D7）：输入 ≤60 字符且含字母或中文时，搜索主行立即显示，翻译与联想在后台并行补充（最多等 1.8 秒，超时/失败自动退化为跳转行），不阻塞输入与搜索；成功在首行显示译文，回车复制译文；翻译源可选 MyMemory（在线直出）/ Google 跳转 / 必应跳转
- **搜索**：其余输入走当前引擎（11 个内置 + 自定义）；开启「搜索联想」后必应 / 百度拉取候选项（防抖 90ms，取前 8 条，失败静默退回搜索）
- **历史**（D5）：空输入聚焦显示最近 20 条，只存本机，可在设置里清空
- **打开方式**（D12）：搜索结果是否新标签页打开，独立于图标打开方式

### 组件（24 个类型，可多实例 / 锁定 / 三档宽度）

- 打开「组件商城」（顶栏四宫格按钮 / 右键空白 → 添加组件… / 空分组引导）：本地内置列表，离线可用，按分类（时间 / 效率 / 联网 / 内容 / 工具 / 创意 / 外观）筛选或搜索，点「添加」即加入当前分组
- 时间：日历（含农历/周数）、世界时钟、倒数日、倒数日·单事件、下班倒计时（今日已赚）、下一个假期、番茄时钟（可选白噪音）
- 效率：备忘录、待办（分类 + 进度）、习惯养成；工具：时间戳转换、数字转大写、换算器、网速测试
- 内容：每日英语、今日诗词、每日一言、播客榜；创意：头像生成器（可下载 SVG / PNG）；外观：壁纸组件
- 联网：天气（Open-Meteo）、热搜榜（百度 + 头条，含我的订阅与 20 条）、汇率（按天缓存）、翻译（左右双栏同步对照：自动检测语言、输入即译、复制/交换/网页翻译，支持长文分段；MyMemory 失败时给出明确错误与网页翻译入口）、股市（指数/个股/持仓截图辅助录入）
- 每个组件头部有 ⤢（弹窗放大）、⚙（可配置项）与尺寸按钮（小/中/大）；点击 ⤢ 或双击头部可在 860px 宽弹窗中放大操作（备忘录、待办、股市、翻译等空间更充裕），弹窗关闭后修改自动同步回桌面磁贴；右键或尺寸按钮可调整尺寸、锁定在桌面（锁定后不可拖动、调尺寸、清空或删除）

### 壁纸与外观

- 壁纸类型：纯色 / 渐变 / 图片 URL / 本地图片 / 视频 URL / 本地视频（动态壁纸）；设置 → 壁纸可配置遮罩、毛玻璃、自动切换（间隔分钟 + 多选来源）、切换动效（淡入淡出 / 缩放 / 滑入 / 无）、收藏管理
- 本地壁纸：
  - 设置 → 主题外观 → 壁纸 → 图片 / 视频 可点「上传本地图片 / 上传本地视频」，也可在壁纸库 → 本地壁纸 中统一管理
  - 图片支持 JPG / PNG / WebP / GIF（≤25MB），静态图自动压缩为最长边 2560px 的 WebP 并生成 480px 预览图；GIF 保留动画原文件
  - 视频支持 MP4 / WebM / Ogg（≤80MB），静音自动循环播放；抽取首帧作为列表缩略图
  - 文件存本机 IndexedDB（`tinytab-wallpapers`），配置仅保存 `local:<id>` 引用；首屏快照只镜像小预览图防止闪屏；**不写入导出 JSON，不参与 WebDAV 同步**；换设备后引用本地壁纸会退回默认渐变
  - 本地壁纸支持设为当前、下载原文件、删除；删除当前壁纸会自动退回默认渐变
- 壁纸库应用：来源标签（必应每日一图、Unsplash 图库 Picsum、deepin 壁纸仓库、Wallhaven、360 壁纸挂起说明、本地壁纸、我的收藏）、4K 开关、随机一张、刷新、设为壁纸 / 收藏 / 下载（本地壁纸额外支持上传与删除；本地壁纸不进入收藏）
- 时间字体 11 种（全部本地系统字体栈）与日期格式 5 种（`12 月 18 日` / `2026-12-18` / `12-18` / `2026年12月18日` / `2026.12.18`，均带星期）
- 侧边栏可随壁纸主色着色（纯色/渐变解析、图片 canvas 8×8 采样）

### 布局与书签

- **流式**（默认）：CSS Grid 自动铺排，拖动挤位；组件高度随内容自适应；内容区宽屏最大 `1520px`，有侧边栏时自动预留左侧 92px 避免遮挡，组件按 2 / 3 / 5 列宽度显示，底部不再显示操作提示
- **搜索框**：iTab 风格白色磨砂胶囊（浅色底 + 深色输入文字，深浅壁纸下都保持高对比可读），占位符精简为「搜索或输入网址，回车即可翻译」
- **组件弹窗**：备忘录、待办、股市等全部组件支持头部 ⤢ 弹窗放大，弹窗内保留原组件交互与配置入口，Esc / 点击遮罩关闭
- **设置面板**：iTab 风格左侧图标 tab 导航（11 个分区单页切换，支持 `role=tablist`）+ 右侧白色圆角卡片；主色统一 iTab 蓝 `#3b82f6`，行说明精简隐藏，定位为 620px 窄抽屉
- **自由**：4–12 列对齐，图标与组件可放任意格、可留空；冲突时交换或就近找空位
- **一键整理**：按阅读顺序紧凑重排当前分组并重写 `order`
- **预置分组**：首装自带 常用（8 条）/ 设计 / 产品 / 摸鱼 / 程序员
- **书签管理**：顶栏文件夹图标打开，左侧文件夹树、右侧书签列表可搜索，勾选导入到指定分组（按 URL 去重）或从 Chrome 书签删除所选

### 本地 HTML 网页版

`web/index.html` 单文件零外链，`file://` 直接打开：选择/拖入导出的 JSON 或加载示例，只读渲染分组、链接、文件夹与主题；不请求网络，数据只在内存处理。也可从 设置 → 实验功能 → 打开网页版进入。

## 跨设备同步（WebDAV / 自建服务）

已移除原 GitHub Gist 同步（国内访问 api.github.com / raw.githubusercontent.com 不稳定），改为两种可选方式，在 **设置 → 同步** 顶部分段控件里切换「关闭 / WebDAV / 自建服务」。两种方式的凭证分开保存在本机，切换不会丢配置；只有当前选中的方式会参与推拉。

### 方式一：WebDAV

适用于坚果云、Nextcloud、群晖、Alist 等任意标准 WebDAV 目录。

1. 准备一个支持 WebDAV 的目录地址（例如 `https://dav.jianguoyun.com/dav/`），以及用户名/应用专用密码
2. 设置 → 同步 → 选择「WebDAV」：填写 WebDAV 目录地址、远程文件路径（默认 `tinytab/tinytab.json`）、用户名、密码
3. 点「保存并连接」：浏览器会按该服务器域名申请一次 host 权限（选择允许）；首次连接会先拉取远端，远端 404 则自动上传本地配置
4. 之后可随时点「立即推送 / 立即拉取 / 断开」，顶栏同步状态点也可点击拉取

- 推拉单任务串行；首次 PUT 遇到父目录不存在（404/409）会自动用 MKCOL 逐级创建远程目录
- 凭证（地址/路径/用户名/密码）单独存本机 `chrome.storage.local` 的 `tinytab.dav`，**不会**写进导出 JSON，也不会上传到远程配置文件；密码为本机明文存储，建议使用 HTTPS 与应用专用密码
- 远程配置文件为 UTF-8 JSON（`Content-Type: application/json`），只包含 `tinytab.config`

### 方式二：自建服务（Node + SQLite，账号密码登录）

配套的 `sync-server/` 是一个零构建的 Node 服务：Express + `node-sqlite3-wasm`（纯 JS/WASM 的 SQLite 驱动，Node 20+ 可用、免原生编译），账号密码（scrypt 加盐哈希）登录发 Bearer token，SQLite 存用户、token 哈希与同步文档。**不开放自助注册**：账号只能由管理员（你）在服务端创建——浏览器打开 `/admin` 管理后台，或用命令行；用户登录后可以在扩展里改自己的密码。

本地跑起来（在 `sync-server` 目录）：

```powershell
npm install
npm start                                  # 默认 http://localhost:8787，首次启动自动建 data/sync.db
# 浏览器打开 http://localhost:8787/admin → 首次先设置管理员密码 → 登录后在页面里新建/重置/踢下线/删除用户
npm run user:add -- alice 你的密码         # 或用命令行建账号（不写密码会交互隐藏输入）
npm run user:list                          # 查看已有账号
npm run user:passwd -- alice 新密码        # 命令行重置密码（该账号所有设备下线）
npm run admin:reset                        # 忘记管理后台密码：清空后可重新初始化
npm test                                   # 接口测试 15 项（账号认证 7 项 + 管理后台 8 项）
```

管理后台（`/admin`）能做什么：

- 首次访问无管理员密码时先设置（至少 8 位）；之后用管理员密码登录，Cookie 会话 7 天；右上角可改管理员密码、退出
- 概览统计：账号数 / 已同步账号 / 在线设备 / 配置总大小
- 用户列表：ID、用户名、创建时间、同步版本、最近同步、配置大小、在线设备数
- 操作：**新建用户**（可随机生成 12 位密码）、**重置密码**（该用户全部设备下线）、**踢下线**（吊销登录态，保留配置）、**删除**（连带删除 token 与同步数据）

然后到扩展 **设置 → 同步 → 自建服务**：

1. 服务地址填 `http://localhost:8787`（公网部署填你的 HTTPS 域名）
2. 填用户名和密码点「登录」（用户名 2–32 位字母/数字/中文/`_ . -`，密码 6–128 位）
3. 浏览器会按该服务域名申请一次 host 权限（选择允许）；登录成功后自动拉取云端配置，服务端为空则把本地配置推上去
4. 其它设备填同一地址、用同一账号登录即可同步；可随时「立即推送 / 立即拉取 / 退出登录」
5. 登录后账号行会多出「修改密码」按钮：填原密码 + 新密码确认即可；改完本机保持登录，**其它设备会被服务端强制下线**，需用新密码重新登录

接口与规则：

| 接口 | 说明 |
|---|---|
| `POST /api/auth/login` | `{username, password}` → `{token, user}`；错误 `401`，同一 IP+用户名 10 分钟内失败 10 次 `429` |
| `POST /api/auth/password` | 需 Bearer；`{oldPassword, newPassword}` → `{ok:true}`；原密码错 `401`，新密码不合规 `400`，新旧相同 `400`；成功后吊销该账号其它设备的 token（当前设备保留） |
| `POST /api/auth/logout` | 吊销当前 Bearer token |
| `GET /api/me` | `{user, rev, updatedAt}`，用于校验 token |
| `GET /api/sync` | `{rev, updatedAt, data}`，带 `ETag: "rev-N"`，`If-None-Match` 命中返回 `304` |
| `PUT /api/sync` | `{baseRev, data}`；`baseRev` 等于服务端当前 rev 则写入并 `rev+1`（`200 {rev, updatedAt}`），否则 `409 {conflict:true, rev, updatedAt, data}` 带回最新文档 |

- 不提供 `POST /api/auth/register`（→ 404）；建号与管理员重置密码只能在服务端操作：管理后台 `/admin`（Cookie 会话 + 写操作需 `X-Admin: 1`，已从 CORS 排除）或本机 CLI（`sync-server/package.json` 里的 `user:add` / `user:passwd` / `user:list` / `admin:reset`）
- 扩展侧冲突策略与 WebDAV 一致：409 时比较本地与远端 `updatedAt`，远端新则采用远端，本地新则以服务端 rev 重试推送（最多 3 次）
- 本地改动防抖 `1500ms` 自动推送；失败按 `5s / 15s / 45s` 退避重试，401/403/404/413 等不重试；状态实时显示在设置页状态行与顶栏同步状态点
- 只保存 token（`tinytab.backend`：`{baseUrl, token, user, rev, etag, lastSyncAt}`），**不保存密码**，也不写入导出 JSON；退出登录会通知服务端吊销 token 并清空本机凭证
- 公网部署务必放在 HTTPS 后面（Nginx / Caddy 反向代理），反向代理需保留 `Authorization`、`If-None-Match` 头并透传 `ETag`；`PORT`、`DB_PATH` 可在 `sync-server/.env` 配置（见 `.env.example`）
- 旧版本升级：没有 `tinytab.syncMode` 且本机已保存过 WebDAV 地址的用户，首次启动自动迁移为「WebDAV」

### 共用规则

- 本地改动（添加/编辑/排序、组件、设置等）防抖 `1500ms` 后自动推送；失败按 `5s / 15s / 45s` 退避，最多 3 次
- 首次绑定或更换服务器/账号时强制先拉远端，避免本地种子数据覆盖已有配置
- 搜索历史、壁纸轮换时间、本地壁纸二进制不同步；组件数据/壁纸收藏/在线壁纸 URL 随 `tinytab.config` 同步
- 顶栏同步状态点：未配置时点击打开设置；已配置时点击立即拉取

## 目录结构

```
manifest.json          MV3 清单（v0.4.6）
newtab.html            唯一页面（搜索下拉、全局查找、书签管理/壁纸库/组件商城容器）
css/tokens.css         设计令牌（深/浅色、栅格、间距）
css/app.css            组件与 M3 样式
js/main.js             启动、时钟、快捷键、右键菜单、滚轮切组、待添加队列、?panel 预览
js/background.js       MV3 Service Worker：右键菜单 / 一键添加 / omnibox / alarms
js/store.js            数据模型与增删改（唯一数据源）：分组、文件夹、组件、设置、布局
js/grid.js             图标栅格与文件夹磁贴/弹层、拖拽、右键菜单
js/groups.js           分组条（含左移/右移）
js/sidebar.js          侧边栏分组与自动隐藏热区
js/widgets.js          组件宿主（尺寸/锁定/右键/挂载生命周期）
js/widget-registry.js  组件注册表：18 个本地组件 + 分类/商城元信息
js/widget-registry-net.js  6 个联网组件：天气/热搜/测速/汇率/翻译/股市
js/widget-lib.js       组件纯逻辑：农历转换封装、节假日、人民币大写、换算、天气/汇率解析、证券代码、本地内容包、头像生成
js/lunar.js            公历转农历、农历节日、闰月
js/lunar-data.js       1900–2098 农历数据表
js/widget-store.js     组件商城面板
js/translate.js        翻译源、语言检测、请求与缓存
js/wallpaper.js        壁纸源、壁纸库面板（含本地壁纸标签）、收藏/下载/随机/自动轮换
js/local-wallpaper.js  本地壁纸 IndexedDB 存储：图片压缩、视频预览帧、objectURL 缓存、下载/删除
js/theme.js            主题、壁纸（纯色/渐变/图片/视频/本地引用）、切换动效、主色取样、图标文字与字体属性
js/search.js / calc.js / suggest.js / searchbox.js   搜索引擎、算式、联想、搜索下拉与快捷翻译行
js/quickfind.js        全局查找（图标/文件夹子项/Chrome 书签）
js/pinyin.js / pinyin-data.js   拼音首字母 + 全拼（GB2312 3755 字）
js/iconlib.js / icons.js / sites.js   图标库、图标渲染降级、内置站点
js/dialog.js / prompt.js / menu.js / ui.js / platform.js   弹窗、菜单、toast、平台封装
js/bookmarks.js        书签管理应用
js/webdav.js           WebDAV 同步（可选域名授权、MKCOL 建目录、GET/PUT、队列与退避重试）
js/sync-backend.js     自建服务同步（登录/修改密码、Bearer、ETag、rev 乐观锁 409 重试、队列与退避重试）
js/sync.js             同步总入口：按 tinytab.syncMode 路由到 webdav / sync-backend
sync-server/           自建同步服务端（Express + node-sqlite3-wasm，Node 20+；账号密码登录；admin/ 为 /admin 管理后台静态页面；test/ 为接口测试）
web/index.html         本地离线只读网页版
tools/selftest.html    开发自测页（不随扩展加载，需通过 http(s) 或扩展页面运行以支持 IndexedDB）
tools/run-selftest.mjs 无头 Chrome 自测脚本（内置本地静态服务器 + CDP 轮询结果）
tools/test-sync-backend.mjs 自建服务端到端测试（真实 sync-server + 无头 Chrome，含设置页 UI 登录与改密流程）
tools/test-admin-ui.mjs     管理后台 UI 端到端测试（无头 Chrome，初始化/建号/改密/踢下线/删除/修改管理员密码）
```

数据结构（节选）：

```json
{
  "version": 1,
  "updatedAt": 1766000000000,
  "activeGroupId": "g-common",
  "settings": {
    "theme": "auto", "minimal": false, "blur": true,
    "quickTranslate": true, "translateSource": "mymemory", "clockFont": "sans",
    "sidebar": { "show": true, "autoHide": false, "tint": true },
    "experimental": { "folders": true },
    "wallpaper": {
      "type": "gradient", "value": "linear-gradient(...)", "dim": 0.12,
      "transition": "fade", "video": "",
      "auto": { "enabled": false, "minutes": 30, "sources": ["bing", "picsum"] },
      "favorites": []
    }
  },
  "groups": [{ "id": "g-common", "name": "常用" }],
  "links": [
    { "id": "uuid", "groupId": "g-common", "title": "GitHub", "url": "https://github.com",
      "icon": { "type": "auto", "value": "", "bg": "", "size": "", "width": 1, "zoom": 100 },
      "order": 10, "pos": null },
    { "id": "uuid", "groupId": "g-common", "kind": "folder", "title": "资料夹",
      "icon": { "...": "" }, "children": [{ "id": "uuid", "title": "文档", "url": "https://..." }],
      "order": 20, "pos": null }
  ],
  "widgets": [
    { "id": "uuid", "type": "calendar", "groupId": "g-common", "order": 90,
      "size": { "w": 2, "h": 1 }, "pos": null, "locked": false, "data": {} }
  ]
}
```

- `id` 用 `crypto.randomUUID()`；`order` 以 10 为步长
- `pos: {c, r}` 仅自由布局使用；旧配置（M1/M2）在 `migrate()` 里自动补齐默认值

## 本地预览与自测

带 `?panel=` 参数直接打开界面态：

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" `
  --allow-file-access-from-files `
  "file:///E:/www/chromeProject/tinytab-chrome/newtab.html?panel=settings"
```

`panel` 可选：`settings` / `add` / `memo` / `minimal` / `quickfind` / `bookmarks` / `wallpapers` / `store` / `widgets`（全部组件演示）。

回归自测（255 项断言，覆盖 M1 + M2 + M3 + v0.3.1 + v0.4.0 本地壁纸与 WebDAV + v0.4.1 首页视觉与翻译组件 + v0.4.2 iTab 风格布局/设置面板与组件弹窗 + v0.4.3 组件宽高自由拉伸 + v0.4.4 首帧闪白修复 + v0.4.5 组件小尺寸排版/联动/导出/持仓修复 + v0.4.6 翻译组件留白与间距优化）：

```powershell
node "E:\www\chromeProject\tinytab-chrome\tools\run-selftest.mjs"
```

脚本会启动本地静态服务器（让 IndexedDB 在 http://127.0.0.1 可用）、拉起无头 Chrome 并轮询真实时间下的自测结果；底部应显示 `RESULT ALL PASS  通过 255 / 失败 0`。加 `--verbose` 可查看全部断言。

自建同步端到端测试（会起临时 SQLite 的真实 `sync-server` + 无头 Chrome，覆盖管理员建号/无自助注册/登录/推送/304/冲突/退出/设置页 UI/修改密码共 48 项）：

```powershell
node "E:\www\chromeProject\tinytab-chrome\tools\test-sync-backend.mjs"
```

管理后台 UI 端到端测试（无头 Chrome 走完初始化管理员密码 → 建号 → 改密 → 踢下线 → 删除 → 退出重登 → 修改管理员密码，共 37 项；加 `--screenshot <目录>` 可保存页面截图）：

```powershell
node "E:\www\chromeProject\tinytab-chrome\tools\test-admin-ui.mjs"
```

> 说明：`local-wallpaper.js` 在 `file://` 下会拒绝打开 IndexedDB（部分 Chromium 会挂起 `indexedDB.open`），因此 `file://` 预览不支持上传本地壁纸；扩展页面（`chrome-extension://`）与 http(s) 页面正常。Node 逻辑测试（55 项）与无头 Chrome 自测分别覆盖纯逻辑与界面/模块集成。

## 已知限制

- 在线 URL 壁纸不下载、不缓存原图；图片/视频断网时退回纯色底
- 本地壁纸二进制只存当前浏览器本机 IndexedDB：**不同步到 WebDAV，也不随导出 JSON 跨设备迁移**；远程配置引用了本机不存在的 `local:<id>` 时会退回默认渐变；卸载扩展/清理站点数据会丢失本地壁纸
- 本地图片上传上限 25MB（自动压缩到最长边 2560px WebP；GIF 保留原文件），本地视频上限 80MB（原文件保存，Chrome 能否解码取决于视频编码）
- WebDAV 建议使用 HTTPS 与应用专用密码；密码以明文存于本机 `chrome.storage.local`。仅支持标准 GET/PUT/MKCOL；需要服务端允许这几个方法，自签名证书或特殊鉴权可能连接失败；同步冲突按 `updatedAt` 较新覆盖较旧，不做字段级合并
- 自建服务：账号不开放自助注册，只能由管理员在服务端的管理后台 `/admin` 或 `npm run user:add` 创建；管理后台管理员密码存 `meta` 表（scrypt），会话 Cookie `tt_admin` 7 天，忘记密码用 `npm run admin:reset` 重置；扩展只保存 Bearer token（不存密码），但 token 本身等同登录态，请勿泄露 `tinytab.backend`；服务端 token 不设过期时间（退出登录/修改密码/管理员重置密码即吊销）、未内置 HTTPS，公网部署请自行加 HTTPS 反代；`sync-server` 需要 Node ≥ 20（SQLite 驱动为 `node-sqlite3-wasm` 纯 JS/WASM，免编译）；同样不做字段级合并，冲突按 `updatedAt` 较新覆盖较旧
- 联网内容源当前实测可用：Open-Meteo、必应壁纸、Picsum（Unsplash 图库）、deepin（GitHub raw）、百度热搜、头条热榜、open.er-api、MyMemory、hitokoto、iciba、eastmoney、Cloudflare 测速；微博/知乎/B 站/抖音热搜、Wallhaven（超时）、360 壁纸、Unsplash 官方 API、今日诗词在线接口当前不可用：热搜只保留百度 + 头条，播客榜/今日诗词使用本地内容包，每日英语/每日一言有本地兜底
- `web/index.html` 为只读浏览器，不提供编辑能力；数据只在内存处理
- 站点图标依赖浏览器本地缓存：没访问过的站点会显示「首字 + 稳定色」文字图标
- 拼音数据只覆盖 GB2312 一级汉字 3755 字，少量生僻字请用网址或原名片段搜索
- 上市 / 节假日：法定节假日表内置 2027 官方数据，2028 为估算并在组件内标注；农历数据覆盖 1900–2098
- 股市截图导入仅作辅助参照，不做 OCR
- 时钟字体全部为本地系统字体栈，跨系统渲染略有差异
- `bookmarks` / `contextMenus` / `action+scripting` / `omnibox` / `alarms` / `optional permissions` / `_favicon` 只能在装了扩展的 Chrome 里端到端验证；`http://127.0.0.1` 自测覆盖本地壁纸 IndexedDB 与 WebDAV 请求逻辑（v0.4.0 另用本地 mock WebDAV 验证过 MKCOL / GET / PUT / 鉴权 / 推拉 / 冲突），真实 NAS/坚果云仍需在扩展里用实际账号验证

范围与里程碑见 `docs/TinyTab 功能范围与里程碑.md`，逐项实现映射与验证记录见 `docs/M1-实现说明.md`、`docs/M2-实现说明.md`、`docs/M3-实现说明.md`、`docs/v0.3.1-更新说明.md`、`docs/v0.4.0-更新说明.md`、`docs/v0.4.1-更新说明.md`、`docs/v0.4.2-更新说明.md`。