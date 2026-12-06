# 考时 · ExamClock

考时是一个现代极简的考试专用计时网站。它把考试安排和倒计时放在同一个页面，帮助你在准备和考试过程中专注于眼前的时间。

## 设计理念

以清晰、安静的界面呈现重要信息：翻页数字显示剩余时间，考试日程集中排列，深浅色主题和专注视图适应不同的使用环境。所有安排和设置保存在当前浏览器，无须注册账户。

## 界面预览

![考时首页运行截图](docs/screenshots/home.png)

## 功能

- **自动计时**：根据所选考试模式和设备本地时间，在考试前显示距离下一场开始的时间，考试中显示距离结束的时间。
- **手动计时**：设置小时和分钟，开始、暂停、继续或重置倒计时。
- **翻页时钟**：数字变化时呈现翻页动画；页面恢复可见或计时来源切换时同步当前时间，并遵循系统的减少动态效果设置。
- **考试模式和日程**：内置考研、英语四六级、公务员和资格考试演示模式，也可创建自定义模式，编辑考试科目、日期及起止时间。保存前会检查无效时间，并对重叠场次提示确认。
- **主题和显示**：切换深色或浅色主题，并选择日程中的 12 小时或 24 小时时间格式。
- **考试提醒**：可开启声音和页面视觉提示，在选中模式的考试开始、结束前 5 分钟、结束前 1 分钟及结束时提醒。手动倒计时结束本身暂不提供提醒。
- **全屏专注**：进入简洁的专注视图；浏览器允许时同时进入全屏，可使用退出按钮或 Escape 返回。
- **本地保存**：考试模式、安排、设置和手动计时状态保存在浏览器的 `localStorage` 中。
- **匿名访问统计**：网站可使用随机访客 ID 统计访问次数，不需要账户；考试安排及计时内容不会作为统计数据提交。详见[隐私说明](public/privacy.html)。

> 考研预设为 2027 年初试安排，采用北京时间；四六级预设按每年 6 月和 12 月的第二个星期六推算，四级为 09:00—11:20，六级为 15:00—17:25，采用北京时间。可在编辑安排中删除不报考的场次或手动修改日程；手动修改后不再自动换期。推算规则并非官方永久安排，实际考试时间以官方通知为准。其他日程默认按设备当前本地时区解释。提醒需要网页保持打开，浏览器后台调度和声音自动播放限制可能影响提醒；关闭网页后不会发送提醒。清除浏览器数据会删除本地记录。

## 技术栈

- React 19、TypeScript
- Vite 6、CSS
- Lucide React 图标
- Vitest 单元测试

## 本地运行

需要 Node.js 20.19 或 22.12 及以上版本，以及 npm。在项目目录执行：

```bash
npm ci
npm run dev
```

在浏览器中打开终端显示的地址。若需要运行已有单元测试：

```bash
npm test
```

## 构建

```bash
npm run build
npm run preview
```

构建命令先执行 TypeScript 检查，再将静态文件输出到 `dist/`；`preview` 用于本地预览构建结果。

## 匿名访问统计与 Cloudflare Pages 部署

网站在浏览器中生成随机 UUID，保存在 `localStorage` 的 `exam_clock_visitor_id` 中；同一浏览器在最近一次成功提交后 30 分钟内不再提交，时间戳保存在 `exam_clock_last_visit`。服务端也对同一 ID 在 30 分钟内的访问原子去重。浏览器存储不可用、接口或数据库不可用时，统计静默跳过，计时器仍可使用。ID 可由用户修改或清除，因此它只适合粗略统计，不用于身份认证。不同浏览器或清除存储后会生成不同 ID。

Pages 使用原有构建命令 `npm run build` 和输出目录 `dist`；仓库根目录的 `functions/` 由 Pages Functions 执行，无需迁移到独立 Worker。`public/_routes.json` 将访问统计和管理后台的相关路径交给 Functions。`npm run dev` 和 `npm run preview` 只运行 Vite，不执行 Pages Functions；联合测试需要 [Wrangler 的 Pages 本地开发](https://developers.cloudflare.com/pages/functions/local-development/)和[本地 D1](https://developers.cloudflare.com/d1/best-practices/local-development/)。不要将本地测试连接生产数据库，也不要提交本地 `.wrangler/`、`.dev.vars` 或其他凭据。本仓库不提供 Wrangler 部署配置，以免覆盖现有 Pages 控制台配置。

### 私人管理后台

管理员可在正式站点的 `/admin` 登录，查看只读访客汇总和记录，并导出 CSV。导出沿用当前 UUID 搜索条件，按 UUID 升序输出，与列表所选排序无关；导出不是事务快照，期间新加入的记录可能不在文件中。界面使用 UTC+8：今日新增按首次访问时间统计，今日有计数记录按最近一次计数访问时间统计；这不是历史每日访问量或实时在线人数。后台不会发送匿名访问统计请求。

在启用后台前，先完成下文的生产统计配置，然后执行以下步骤：

1. 在 Cloudflare 控制台选择现有 `VISITOR_DB` 所绑定的生产 D1 数据库，在 Console 执行一次 [migrations/0002_admin_security.sql](migrations/0002_admin_security.sql) 的全部内容。该 migration 只创建管理后台所需的安全表，不修改 `visitors` 表或访客记录；已经执行过时无需重复执行。若使用 Wrangler，先核对账户和数据库名称，再运行 `npx wrangler d1 execute <数据库名称> --remote --file=./migrations/0002_admin_security.sql`。不要把占位名称当作真实数据库名称。
2. 在 **Workers & Pages > 现有 Pages 项目 > Settings > Variables and Secrets** 中选择 **Production > Add**，分别输入以下名称和值，选择 **Encrypt** 创建 Secret 后保存：`ADMIN_PASSWORD` 为自行设置的强密码；`ADMIN_SESSION_SECRET` 为独立生成的高强度随机密钥，至少 32 字节。可以在本机执行 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 生成 32 字节随机值的十六进制表示，再将输出安全地复制到控制台。不要复用密码作为密钥，也不要把两者放入前端变量、源代码或 Git 仓库。
3. 确认 Production 已绑定 `VISITOR_DB`，并将 `ANALYTICS_ALLOWED_ORIGIN` 设置为唯一正式站点的完整 HTTPS 来源，例如 `https://example.com`，不带路径、末尾斜杠或通配符。后台对实际请求来源和主机进行检查；生产正式域名以外的 Pages 地址不能访问后台。缺少配置时后台拒绝访问。
4. Preview 环境不要配置管理员 Secrets，也不要绑定生产数据库。保存配置后重新部署 Pages；Pages 的变量和 Secret 变更在下一次部署时生效。构建命令和输出目录保持不变。
5. 在正式域名访问 `/admin`，确认正确密码可以登录、错误密码无法登录、退出后需要重新登录；在未登录的浏览器确认访客数据和 CSV 接口被拒绝。在 `*.pages.dev` 或其他非正式域名确认后台不可访问。打开首页确认计时器和匿名统计仍正常。数据库、Secrets、正式域名与生产环境的实际效果必须在自己的 Cloudflare 账户中验证。

后台使用有效期 24 小时的安全签名会话，Cookie 设置 `HttpOnly`、`Secure`、`SameSite=Strict`；访客数据接口会在服务端验证会话。登录限流使用 D1 中持久化的全局计数：从首次尝试开始的 15 分钟窗口内最多 5 次尝试，成功登录也计入。该限制在实例之间共享，数据库不可用时拒绝登录；其他人持续尝试也可能使管理员暂时无法登录，等待窗口结束后再试。它不依赖浏览器限制，也不额外保存访客 IP。

#### 修改密码或会话密钥

在同一 Pages 项目的 **Production > Variables and Secrets** 中更新 `ADMIN_PASSWORD`；如需轮换签名密钥，更新 `ADMIN_SESSION_SECRET` 并使用新生成的独立随机值。保存后重新部署，确认正式域名已切换到新部署，再访问后台并用新密码登录，使服务端观察到新凭据并撤销旧会话。登录后，在确认正确的生产 D1 数据库后，通过 Console 执行 `DELETE FROM admin_sessions;` 清除所有会话，然后重新登录验证。该语句只清除管理员会话，不删除访客记录。

如果凭据从 A 改成 B，部署后尚未使用 B 成功登录就回退成 A，服务端可能无法观察到中间的 B；因此每次轮换都应执行上述登录和会话清理，回退前也应清除会话。修改密码前的部署不会立即获得新值，回滚部署可能恢复旧配置。不要在提交、截图、日志或工单中包含密码、密钥或 Cookie。

#### 本地联合测试

联合测试需要本地 D1 中的两份 migration（`0001_visitors.sql` 和 `0002_admin_security.sql`）；按 [Cloudflare 本地 D1 文档](https://developers.cloudflare.com/d1/best-practices/local-development/)初始化独立测试库，切勿使用生产数据。本仓库的普通 Vite 开发服务器不运行 Functions。构建后，可用 Wrangler 的 `pages dev` 启动 HTTPS 服务并绑定本地 D1；`--d1 VISITOR_DB` 和 `--persist-to` 指向本地资源。将允许来源设为本地 HTTPS 地址，并单独设置仅用于本地的密码及随机会话密钥；不要复用生产凭据。自签名证书可能需要浏览器确认，测试完毕后停止服务。

例如，以下启动命令中的密码和密钥仅是本地测试值：

```bash
npm run build
npx --yes wrangler@4.171.0 pages dev dist --d1 VISITOR_DB --persist-to .wrangler/admin-local --port 8902 --local-protocol https --binding ANALYTICS_ALLOWED_ORIGIN=https://localhost:8902 --binding ADMIN_PASSWORD=local-test-password --binding ADMIN_SESSION_SECRET=local-test-key-0123456789abcdef0123456789
```

在 `https://localhost:8902/admin` 验证登录、统计和退出。命令行参数会出现在进程信息或终端历史中，因此不要通过这种方式传入真实凭据。`.wrangler/`、本地配置和测试密钥不得提交；在暂存前用 `git status --untracked-files=all` 检查，不要假设本地忽略规则已经提交到仓库。

### 首次启用生产统计

1. 在 Cloudflare 控制台的 **Storage & Databases > D1 SQL Database** 选择 **Create Database**，创建 `exam-clock-analytics`。在该数据库的 Console 中执行仓库 [migrations/0001_visitors.sql](migrations/0001_visitors.sql) 的全部内容；该初始化 SQL 可以重复执行。也可使用已登录且有权限的 Wrangler 执行 `npx wrangler d1 execute exam-clock-analytics --remote --file=./migrations/0001_visitors.sql`。执行前确认当前账户和目标数据库。
2. 在生产站点所属的 Cloudflare zone 中，先按下节配置并验证 `/api/visit` 的边缘限流。如果无法覆盖所有准备启用的生产入口，暂不要启用统计。
3. 在 **Workers & Pages > 现有 Pages 项目 > Settings > Bindings > Add > D1 database bindings**，在 Production 环境创建绑定：变量名 `VISITOR_DB`，数据库选择 `exam-clock-analytics`。将生产环境变量 `ANALYTICS_ALLOWED_ORIGIN` 设置为受限流保护的生产页面完整来源，例如 `https://example.com`；不带路径、末尾斜杠或通配符，协议和端口须与浏览器地址一致。它不是凭据。来源未配置、与请求来源不符或数据库未绑定时，接口不写入。
4. 保留 Preview 环境不绑定数据库；若需要预览统计，创建**独立**预览数据库、执行同一初始化 SQL，并在 Preview 环境单独配置其绑定和允许来源，确保不会连接生产库。动态生成的 Preview 地址需要与配置来源完全匹配。普通本地 Vite 不连接生产库。
5. 保存设置并重新部署 Pages。打开受保护的生产来源后，在浏览器网络面板确认 `POST /api/visit` 完成，再到 D1 Console 执行下方查询；短时间刷新不应增加计数。生产数据库、绑定、变量、限流及真实写入均需在自己的 Cloudflare 账户中实际配置并验证。[Cloudflare Pages 绑定说明](https://developers.cloudflare.com/pages/functions/bindings/)

上线前，运营者还须针对实际受众和适用地区落实访客告知及可能需要的同意或反对机制。当前首页没有统计选择入口，也没有隐私说明链接；可直接访问 `/privacy.html`。不要仅凭此说明认定已满足所有地区的隐私要求。

### 边缘限流

在受保护的 zone 中进入 **Security > Security rules**，选择 **Create rule > Rate limiting rules**。匹配 URI Path 等于 `/api/visit`，按 IP 计数；可先设置每 10 秒超过 10 次时 Block 10 秒，再根据实际流量和套餐调整并部署。共享网络的正常访客可能受影响。Free 套餐表达式字段和规则数量有限，界面选项以账户为准。Cloudflare 的计数和缓解存在延迟，限流并非绝对上限，也不能阻止所有分布式攻击。

仅针对自有 zone 的规则不应假设覆盖 `*.pages.dev` 或其他入口。确认所有启用写入的来源都经过所配置的限流；本项目通过 `ANALYTICS_ALLOWED_ORIGIN` 限定可写入的单一来源。来源检查只能限制普通跨域请求，不能验证请求者身份；攻击者可伪造请求。Cloudflare 为边缘限流会处理来源 IP，但应用统计代码不读取 IP，也不将 IP 写入 D1。参见 [Cloudflare 限流规则](https://developers.cloudflare.com/waf/rate-limiting-rules/)和[创建限流规则](https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/)。

### 查看和清理记录

在 Cloudflare 控制台选择正确的 D1 数据库并打开 Console。以下 SQL 直接在控制台执行；时间为 UTC，`last_visit` 是最近一次被计数的访问时间。

```sql
-- 查看汇总
SELECT COUNT(*) AS visitors, COALESCE(SUM(visit_count), 0) AS visits FROM visitors;

-- 查看最近记录
SELECT visitor_id, first_visit, last_visit, visit_count
FROM visitors ORDER BY last_visit DESC LIMIT 100;

-- 先确认将被清理的记录数量
SELECT COUNT(*) AS expired_visitors FROM visitors
WHERE julianday(last_visit) < julianday('now', '-90 days');

-- 手动清理最近一次计数早于 90 天的记录
DELETE FROM visitors WHERE julianday(last_visit) < julianday('now', '-90 days');
```

90 天是建议的手动清理周期，不是自动到期承诺：需由运营者定期执行删除语句，并检查 Cloudflare 备份及其他日志的适用保留政策。浏览器中的 ID 和时间戳会保留到用户清除站点数据；清理数据库不会删除浏览器中的数据。

## 后续方向

- 补充浏览器交互、不同设备及无障碍体验的自动化验证。
- 评估手动倒计时结束提醒等体验改进。
- 持续完善日程编辑与数据管理体验。

以上为后续方向，具体范围和时间尚未确定。

## 开源协议

本项目采用 [MIT 协议](LICENSE)。
