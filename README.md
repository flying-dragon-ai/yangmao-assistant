# 羊毛助手

个人 Windows 优惠追踪网页版，默认只在本机运行。首次联网从八个来源读取公开报价，无需模型、原宿主账号或云服务器。 [什么值得买](https://www.smzdm.com/jingxuan/) · [逛丢](https://guangdiu.com/) · [小米商城](https://www.mi.com/shop) · [华为商城](https://www.vmall.com/index.html) · [当当图书频道](https://book.dangdang.com/) · [苏宁易购](https://www.suning.com/) · [猫眼演出](https://show.maoyan.com/qqw/) · [大麦](https://www.damai.cn/)

## 在 Windows 上使用

1. 从 [Releases](https://github.com/flying-dragon-ai/yangmao-assistant/releases) 下载 `yangmao-assistant-Windows-x64.zip`，完整解压到可写目录，双击 `启动羊毛助手.exe`。已有服务时会打开 [本机网页](http://127.0.0.1:3787/)。
2. 在发现优惠页输入关键词，按平台、来源、类别和金额筛选。可粘贴什么值得买或逛丢原文，也可粘贴支持的商城商品地址。华为链接须包含商品及规格编号，苏宁使用原链接中的店铺和商品编号。详情会标明报价类型。华为可用本机 Chrome 或 Edge 导入首页未收录的规格、回查同规格商城标价，遇到下架或规格不一致会保留历史。苏宁追踪上海公开报价，商品页可能要求登录。
   粘贴得物商品页或含一个得物商品短链的分享文本，可查看公开商品资料和官方入口。预览中的发售价不会进入优惠历史。尺码售价和费用以 App 中看到的结算条件为准。
   粘贴含商品编号的抖音商城官方地址，可确认商品编号并打开原商品入口。配置精选联盟应用后可以查询联盟参考价。直播优惠和结算金额在 App 核对。
   粘贴微信小店官方商品短链，可查看公开标题和店铺、复制微信商品口令、打开官方页。官方页面标记的商品下架和链接失效会在预览中提示。规格、买家优惠和应付金额在微信里核对。
   粘贴小红书商城商品链接，可导入对应规格的公开标价。页面有商家券时会同时显示适用条件和券后参考价。关注以同规格普通标价绘制历史，配送、优惠资格和应付金额在平台结算页核对。
   “演出娱乐”可查看和关注猫眼上海目录及大麦北京、上海精选。也可以粘贴大麦官方详情链接定向导入并回查。大麦详情中的「查看场次优惠」会读取公开折扣的日期和票档条件。库存、购票资格和应付金额以平台订单确认页为准。
3. 部分推广入口支持“从推广链接定位原商品”。核对商品后选择“填入关注设置”，也可手填同平台 HTTPS 商品链接，保存关注。定位到地址仍需在商城核对商品和规格。
   发现页会把同一京东 SKU、同一华为规格、带相同规格编号的同一淘宝或天猫商品，以及店铺和商品编号都相同的苏宁报价归到一张卡片。展开可查看各条来源报价和原文。推广线索需先在详情中核对商品、店铺、规格和成色。各条关注、提醒、报价历史仍分别记录。
   “含券优惠”还提供美团外卖官方活动、时间、适用范围和 App 内参与路径。活动有效期按北京时间判断，断网时标记并保留最近一次核对的有效活动。餐品、费用和应付以美团 App 为准。 [美团外卖官方活动目录](https://source.meituan.com/food-delivery)
4. 在系统设置中开启来源降价提醒或关键词订阅。在商品详情中设置开抢时间。消息中心保存站内提醒。关闭网页后本机服务继续工作，停机期间不补执行过期任务。
   在「我的关注」展开「图书按 ISBN 比价」，粘贴不同平台的两个商品详情链接，查看当当、孔夫子旧书网或新华书店网上商城的公开标价和版本资料。印签、套装和成色差异会单独提示。实际应付金额在各平台结算页核对。
5. 先在账号管理中登记平台别名，从已绑定链接的关注详情展开“按结算页核算到手价”。用该账号打开商品，在平台查看下单前的结算明细，按整单填写，包邮填 0。已对照明细时勾选确认，可把当前购买条件固定到目标价提醒。首次达标和之后的新低写入消息中心。
   需要留证时，在该账号下展开「账号截图」，选取 PNG、JPEG 或 WebP 图片，预览后保存。浏览器会把截图重新编码成 PNG，截图仅写入本机 `data/screenshots`，保留 7 天。可在该账号下清除，或者从系统设置的「本机留存」清除全部。
6. 退出时双击同目录 `停止羊毛助手.exe`。升级前停止服务，保留自己的 `data` 目录。不要转发使用过的整个目录。

**当前限制**　自动跟踪覆盖优惠来源，个人到手价提醒由用户核对平台结算页后触发。商城 SKU 自动结算复核、自动领券、价保申请和下单仍待实现。实际接入范围和失败证据见[实施记录](docs/实施记录.md)。

## 源码开发

Windows x64，Node.js 24.15 以上的 24.x 版本，pnpm 12.11.2。开发机使用 Node.js 24.21.0。首次安装需要联网或已有本机依赖缓存。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

开发网页使用 127.0.0.1 的 5173 端口，API 使用 3788，数据库位于 `.local/dev`。生产版使用 3787，默认数据目录为启动目录下的 `data`。便携版与 `pnpm start` 请分开启动。

### 项目目录

| 目录 | 内容 |
| --- | --- |
| `src/` | 网页界面、商品链接规则和报价模型 |
| `server/` | 本机 API、SQLite、来源适配器和独立公开采集服务 |
| `tests/` | 回归、真实网页及便携包验收 |
| `launcher/`、`scripts/` | Windows 启停、打包和私有 ECS 同步 |
| `docs/` | 产品决策、范围和实测记录 |

源码克隆后按上方命令安装并启动。Windows 便携包在构建机运行 `pnpm package:win` 生成。本地数据库、日志、配置凭证和生成包由 Git 忽略。

| 命令 | 用途 |
| --- | --- |
| `pnpm lint` | ESLint、TypeScript 校验 |
| `pnpm test` | 在 tests 目录运行离线单元和接口回归 |
| `pnpm build` 后 `pnpm start` | 生成生产包并启动本机网页 |
| `pnpm test:e2e` | 构建后使用本机 Chrome 和真实公开优惠，在 4978 端口和临时库中测试。需要网络 |
| `node tests/jd.mjs g31126531` | 在已启动的本机版对一个已收录的逛丢条目执行只读跳转实测。请替换为当前条目标识。若受平台访问限制，返回码为 2 并停止 |
| `node tests/mi.mjs m25971` | 在已启动的本机版用 Chrome 核对小米商城已收录商品的官方地址和页面标题。可替换为当前的小米条目标识 |
| `node tests/vmall.mjs` 与 `node tests/dangdang.mjs` | 用已启动的本机版核对当前收录的华为规格或当当图书页面。可指定条目标识 |
| `BASE_URL=http://127.0.0.1:4988 node tests/vmall-detail.mjs` | 用独立测试库核对华为首页未收录规格的导入、官方跳转、关注及自动回查 |
| `BASE_URL=http://127.0.0.1:4978 node tests/suning.mjs` | 对使用独立测试库的实例核对苏宁原商品或登录转向，并测试收藏和公开报价历史 |
| `BASE_URL=http://127.0.0.1:4981 node tests/maoyan.mjs` | 在包含当前猫眼验收样本的独立测试库中验证窄屏筛选、官方演出跳转、关注与公开报价历史 |
| `node tests/damai.mjs` | 构建后用 Chrome 和真实公开数据核对大麦目录、场次优惠、官方演出跳转及关注回查 |
| `node tests/wechat-shop.mjs` | 构建后用真实微信小店短链验证商品预览、复制操作、官方页跳转、下架与失效状态。需要网络 |
| `node tests/xiaohongshu.mjs` | 构建后用真实小红书商品验证窄屏导入、规格和券条件、商品跳转、同规格关注回查以及下架识别。需要网络 |
| `BASE_URL=http://127.0.0.1:4983 node tests/meituan-campaigns.mjs` | 用生产构建和独立测试库在窄屏核对仍有效的美团外卖活动及官方规则跳转。需要网络和仍有效的验收活动 |
| `BASE_URL=http://127.0.0.1:4981 node tests/vip.mjs` | 在已收录逛丢唯品会优惠的独立测试实例中核对定位原商品、关注和来源报价历史 |
| `node tests/dewu.mjs` | 用 Chrome 测试本机版的移动布局，实测解析真实得物商品短链并查看公开资料 |
| `node tests/webhook.mjs` | 构建后使用 Chrome、OpenSSL 和本机回环 HTTPS 接收端，验证关页送达、失败重试及重启续发 |
| `node tests/smtp.mjs` | 构建后使用 Chrome、OpenSSL 和回环 STARTTLS 接收端，验证登录、临时拒收后的重启续发及关页提醒 |
| `node tests/deal-groups.mjs` | 构建后用独立测试库验证同商品归并、各来源详情、价格和窄屏筛选 |
| `node tests/book-compare.mjs` | 构建后用 Chrome 核对真实图书页、版本与成色差异、访问验证及窄屏布局。需要网络 |
| `node scripts/cloud-build.mjs` 后 `node tests/cloud-catalog.mjs` | 用独立数据库检查新旧客户端的云端目录兼容，不需要连接 ECS |
| `node scripts/cloud-build.mjs` 后 `node tests/cloud-retention.mjs` | 用隔离数据库验证 30 天清理、全部过期、分页中断续传及缺口提醒去重 |
| `node scripts/test-clean.mjs` | 在 .local 的新目录中从缓存安装锁定依赖并重新构建 |
| `pnpm package:win` | 重新构建并生成 Windows 便携目录、ZIP 和校验文件。构建机还需要 Go 和 Python 3.10+，本机缺少 Node 授权文本时会联网读取同版本文件 |
| `pnpm test:portable` | 从 ZIP 解压新副本，验证启动、关页提醒、停机、重启和持久化。3787 须空闲 |
| `node tests/retention.mjs` | 构建后用独立测试库验证账号截图预览、主动保存、窄屏显示和立即清除 |
| `TEST_TUNNEL=1 node tests/portable.mjs` | 额外通过已建立的私有隧道验证增量同步，使用 Git Bash |

## 本机和云端

- 本机后端以 Fastify、SQLite、Drizzle SQL、Zod 实现。前端使用 React、Vite、Tailwind CSS、Radix Dialog 和按需加载的 ECharts。账号浏览器需要本机 Chrome 或 Edge。
- 有京东联盟开放平台应用时，可在本机启动进程的环境中设置 `YANGMAO_JD_UNION_KEY` 与 `YANGMAO_JD_UNION_SECRET`。重启后，已绑定京东链接的详情页可按 SKU 查询推广商品名和公开报价。密钥来自本机进程环境。此查询结果只用于商品与公开报价参考。接口授权成功有待获得应用凭证后验证。
- 淘宝开放平台应用在本机设置 `YANGMAO_TAOBAO_APP_KEY`、`YANGMAO_TAOBAO_APP_SECRET` 后，可为支持的淘宝和天猫推广链接尝试查询原商品编号。需要应用拥有接口权限。当前离线测试已验证响应解析，仍待凭证联调。
- 多多进宝在本机设置 `YANGMAO_PDD_CLIENT_ID`、`YANGMAO_PDD_CLIENT_SECRET` 和 `YANGMAO_PDD_PID` 后，可从已绑定拼多多商品的关注详情输入官方 `goods_sign` 并查公开推广信息。响应中的最低拼团价供参考，应用授权待实测。
- 唯品会支持从部分逛丢推广入口定位官方原商品，并通过独立账号打开。商品页可能需要登录。配置拥有 `getByGoodsIds` 权限的本机 `YANGMAO_VIP_APP_KEY` 和 `YANGMAO_VIP_APP_SECRET` 后，已绑定商品的关注详情可手动查询联盟参考价。真实应用授权待联调。联盟价独立显示，现有报价历史和个人到手价记录各自保留。 [唯品会联盟](https://union.vip.com/login)
- 抖音精选联盟查询使用本机 `YANGMAO_DOUYIN_APP_KEY`、`YANGMAO_DOUYIN_APP_SECRET` 和拥有 `buyin.kolProductsDetail` 权限的达人或抖客 `YANGMAO_DOUYIN_ACCESS_TOKEN`。有可用券后价时单独展示。未配置时仍能核对官方链接里的商品编号。真实授权尚待联调。 [抖店开放平台](https://op.jinritemai.com/docs/api-docs/61/2866)
- 已有微信小店商家或获得权限集 129 授权的服务商，可在本机启动进程设置有效的 `YANGMAO_WECHAT_SHOP_ACCESS_TOKEN`。重启后从「系统设置 → 微信小店商家授权报价」输入该授权店铺的商品编号，读取线上商品的规格售价及有无库存。有效期由微信授予，本机使用者负责更新。该功能已用固定接口响应验证，真实商家授权待联调。 [微信小店获取商品接口](https://developers.weixin.qq.com/doc/store/shop/API/channels-shop-product/shop/api_getproduct.html)
- 小红书商品链接导入和关注回查在本机直接向商城查询。原分享链接保留在本机，查询只使用商品规格编号。可在账号管理登记小红书账号别名，使用独立浏览器窗口打开原商品。 [小红书商城商品样本](https://www.xiaohongshu.com/goods-detail/64cb5fc5f7e7660001fd8ff8)
- 系统设置的“平台覆盖与验收”显示 32 个计划平台。每项已核对的能力可展开查看渠道、日期和证据。得物普通竞价交易的市场差价规则已标注。 [得物用户协议](https://dewu.com/usage)
- 通用 Webhook 默认关闭。在本机进程设置 `YANGMAO_WEBHOOK_URL` 为自己的 HTTPS 接收地址后重启，在消息中心展开“Webhook 送达记录”发送测试。支持订阅命中、来源降价、结算复核达标或新低、开抢和优惠券到期。仅发送通用标题、事件类型、时间和消息 ID。关页后本机服务继续发送，失败记录可手动重试。没有浏览器端的凭证输入。
- 接收端处理 JSON `POST`，可用 `Idempotency-Key` 去重。配置 `YANGMAO_WEBHOOK_SECRET` 时，`X-Yangmao-Signature` 为 `sha256=` 加原始请求体的 HMAC-SHA256 十六进制值。网络失败、HTTP 408、429 和 5xx 按间隔重试，最多尝试四次。接收地址变更后，旧地址的未送达记录留在原接收地址队列。
- 企业微信、Bark 和 Telegram 可分别启用。在本机启动进程设置对应环境变量后重启，消息中心的每个通道单独测试、查看结果或重试。企业微信使用 `YANGMAO_WECOM_WEBHOOK_URL`，填群机器人的官方地址。Bark 使用 `YANGMAO_BARK_KEY`，自托管时再设 `YANGMAO_BARK_SERVER` 为服务器 HTTPS 基础地址。Telegram 使用 `YANGMAO_TELEGRAM_BOT_TOKEN` 和 `YANGMAO_TELEGRAM_CHAT_ID`，Bot 需要对该会话有发送权限。 [企业微信配置](https://developer.work.weixin.qq.com/document/path/91770) · [Bark](https://bark.day.app/) · [Telegram Bot API](https://core.telegram.org/bots/api#sendmessage)
- 三个通道的「平台已受理」来自各自的成功响应。是否在群聊或设备看到消息仍需查看接收端。推送只含通用标题、时间和消息编号。凭证仅从本机环境读取，状态接口及发布包只含程序和脱敏信息。网络中断后的重试会沿用同一编号，原生推送可能重复显示。
- 飞书群机器人使用 `YANGMAO_FEISHU_WEBHOOK_URL`，启用签名验证时再设置 `YANGMAO_FEISHU_SECRET`。如果机器人限制关键字，可配置「羊毛助手」。 [飞书自定义机器人](https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot?lang=zh-CN)
- 钉钉使用已安装到目标群、拥有机器人发消息权限的企业内部应用。设置 `YANGMAO_DINGTALK_APP_KEY`、`YANGMAO_DINGTALK_APP_SECRET`、`YANGMAO_DINGTALK_ROBOT_CODE` 和 `YANGMAO_DINGTALK_GROUP_ID`。通过群聊酷应用安装时另设 `YANGMAO_DINGTALK_COOL_APP_CODE`。 [钉钉应用机器人发群聊消息](https://open.dingtalk.com/document/development/the-robot-sends-a-group-message)
- 邮件使用 `YANGMAO_SMTP_HOST`、`YANGMAO_SMTP_FROM`、`YANGMAO_SMTP_TO`，每项地址只填一个。要求认证的服务器同时设置 `YANGMAO_SMTP_USER`、`YANGMAO_SMTP_PASSWORD`。`YANGMAO_SMTP_PORT` 默认 465，`YANGMAO_SMTP_TLS=starttls` 时默认 587。也可显式设置 `YANGMAO_SMTP_TLS=implicit` 使用直接 TLS。邮件状态以投递服务器回执为准，收件箱需另行核对。 [SMTP 配置](https://nodemailer.com/smtp)
- 台账按兑现日期和平台、账号、品类统计。给已在平台券包核对的优惠券登记到期时间后，本机会在到期前一天发送站内消息。
- 京东账号可直接打开官方券包和价保页面。价保台账可按本机订单别名登记申请，上一笔结果未明时暂停追加。确认平台允许追加后，系统按相对已申请总差额的增量登记。现金到账、返券和积分分别记账。
- 开抢提醒送达后 15 分钟内可复核本次购买。记录要来自开抢后的结算页并保持在最近 5 分钟内。确认窗口最长 3 分钟，库存由用户核对。确认成功后打开独立账号的原商品页。平台创单和支付仍在商城操作。
- 淘宝和天猫身份复核使用本机环境变量 `YANGMAO_TAOBAO_ACCOUNTS`。值为以本机账号 UUID 为键的 JSON 对象，每个值包含官方授权的 `session` 与本应用获得的预期 OpenUID `expected`。账号 ID 可在账号管理的“开放平台配置”查看。服务须同时配置淘宝应用密钥。浏览器登录会话与开放平台授权各自独立，身份复核只显示接口返回的匹配状态。应用凭证之外的真实联调待验证。
- 个人设置、关注、账号别名、核算和台账保存在本机数据库。每个账号有独立的浏览器目录。移除登记后不会删除浏览器文件，移除前请先退出平台账号。数据库文件没有应用层加密，请保护本机 Windows 用户和文件访问权限。
- 采集运行记录保留 90 天。便携版调试日志按北京时间写入 `logs/app-YYYY-MM-DD.log`，保留最近 14 个自然日。程序启动时与之后每小时清理过期运行记录、截图和便携版日志。过期截图会立即从网页上停止提供访问。价格历史和台账继续长期保留。
- 云端只采集公开优惠。项目没有公网管理页。用 Git Bash 按外部 ecs-cli 交接说明设置当前会话的 ECS_SESSION，运行 `bash scripts/ecs-tunnel.sh` 并保持终端开启。增加 `--watch` 可在连接中断后自动重连。系统设置中可立即同步，或勾选随本机采集同步，默认关闭。中断隧道不影响本机采集。
- 新版同步会声明支持的站点，最多每页拉取 30 批，历史仍按 30 天保留。早期客户端维持每页 10 批及原有来源。若离线期间云端历史已过期，消息中心记录缺口。分页中断后从上次成功写入的位置继续。
- 苏宁易购的关注详情可逐条开启「关机时追踪上海公开报价」。默认关闭，最多 20 条。开启时仅通过私有隧道发送公开店铺号和商品号。ECS 每 30 分钟回查，保留最近 30 天历史。已开启的项目在隧道恢复后自动补拉到本机价格曲线。取消关注也会提交停追。断线时显示等待状态，恢复后重试。
- 定向云端报价用于查看历史。个人到手价仍由本机按规格、账号和实际结算条件复核。ECS 的公开定向追踪与目录都由同一个个人实例负责。
- 云端运行 `server/collector.ts` 的独立构建。已有部署时，在 Git Bash 中运行 `node scripts/cloud-build.mjs` 和 `bash scripts/ecs-switch.sh --publish`。用 `bash scripts/ecs-switch.sh --rollback` 切回上一版。这些命令会短暂停止公开采集容器并保存该服务的 SQLite 快照。操作前按交接约定设置 ECS_SESSION。实测结果见[实施记录](docs/实施记录.md)。

[访谈决策](docs/重构访谈.md) · [术语](CONTEXT.md) · [上游代码来源](THIRD_PARTY.md)
