# 羊毛助手

个人 Windows 优惠追踪网页版，默认只在本机运行。首次联网从[什么值得买](https://www.smzdm.com/jingxuan/)和[逛丢](https://guangdiu.com/)读取公开优惠。没有内置演示数据，无需模型、原宿主账号或云服务器。

## 在 Windows 上使用

1. 完整解压 `release/羊毛助手-Windows-x64.zip` 到可写目录，双击 `启动羊毛助手.exe`。已有服务时会打开 [本机网页](http://127.0.0.1:3787/)。
2. 在发现优惠页输入关键词，按平台、来源、类别和金额筛选。粘贴什么值得买或逛丢原文地址可直接读取单条优惠。详情中的“来源报价”可能是多件均价、会员价或返现价，请查看购买条件。
3. 部分推广入口支持“从推广链接定位原商品”。核对商品后选择“填入关注设置”，也可手填同平台 HTTPS 商品链接，保存关注。定位到地址仍需在商城核对商品和规格。
4. 在系统设置中开启来源降价提醒或关键词订阅。在商品详情中设置开抢时间。消息中心保存站内提醒。关闭网页后本机服务继续工作，停机期间不补执行过期任务。
5. 先在账号管理中登记平台别名，从已绑定链接的关注详情展开“按结算页核算到手价”。用该账号打开商品，在平台查看下单前的结算明细，按整单填写，包邮填 0。已对照明细时勾选确认，可把当前购买条件固定到目标价提醒。首次达标和之后的新低写入消息中心。
6. 退出时双击同目录 `停止羊毛助手.exe`。升级前停止服务，保留自己的 `data` 目录。不要转发使用过的整个目录。

**当前限制**　自动跟踪覆盖优惠来源，个人到手价提醒由用户核对平台结算页后触发。商城 SKU 自动结算复核、自动领券、价保申请和下单仍待实现。实际接入范围和失败证据见[实施记录](docs/实施记录.md)。

## 源码开发

Windows x64，Node.js 24.15 以上的 24.x 版本，pnpm 12.11.2。开发机使用 Node.js 24.21.0。首次安装需要联网或已有本机依赖缓存。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

开发网页使用 127.0.0.1 的 5173 端口，API 使用 3788，数据库位于 `.local/dev`。生产版使用 3787，默认数据目录为启动目录下的 `data`。便携版与 `pnpm start` 请分开启动。

| 命令 | 用途 |
| --- | --- |
| `pnpm lint` | ESLint、TypeScript 校验 |
| `pnpm test` | 在 tests 目录运行离线单元和接口回归 |
| `pnpm build` 后 `pnpm start` | 生成生产包并启动本机网页 |
| `pnpm test:e2e` | 构建后使用本机 Chrome 和真实公开优惠，在 4978 端口和临时库中测试。需要网络 |
| `node tests/jd.mjs g31126531` | 在已启动的本机版对一个已收录的逛丢条目执行只读跳转实测。请替换为当前条目标识。若受平台访问限制，返回码为 2 并停止 |
| `node scripts/test-clean.mjs` | 在 .local 的新目录中从缓存安装锁定依赖并重新构建 |
| `pnpm package:win` | 重新构建并生成 Windows 便携目录、ZIP 和校验文件。构建机还需要 Go 和 Python 3.10+，本机缺少 Node 授权文本时会联网读取同版本文件 |
| `pnpm test:portable` | 从 ZIP 解压新副本，验证启动、关页提醒、停机、重启和持久化。3787 须空闲 |
| `TEST_TUNNEL=1 node tests/portable.mjs` | 额外通过已建立的私有隧道验证增量同步，使用 Git Bash |

## 本机和云端

- 本机后端以 Fastify、SQLite、Drizzle SQL、Zod 实现。前端使用 React、Vite、Tailwind CSS、Radix Dialog 和按需加载的 ECharts。账号浏览器需要本机 Chrome 或 Edge。
- 有京东联盟开放平台应用时，可在本机启动进程的环境中设置 `YANGMAO_JD_UNION_KEY` 与 `YANGMAO_JD_UNION_SECRET`。重启后，已绑定京东链接的详情页可按 SKU 查询推广商品名和公开报价。密钥来自本机进程环境。此查询结果只用于商品与公开报价参考。接口授权成功有待获得应用凭证后验证。
- 淘宝开放平台应用在本机设置 `YANGMAO_TAOBAO_APP_KEY`、`YANGMAO_TAOBAO_APP_SECRET` 后，可为支持的淘宝和天猫推广链接尝试查询原商品编号。需要应用拥有接口权限。当前离线测试已验证响应解析，仍待凭证联调。
- 多多进宝在本机设置 `YANGMAO_PDD_CLIENT_ID`、`YANGMAO_PDD_CLIENT_SECRET` 和 `YANGMAO_PDD_PID` 后，可从已绑定拼多多商品的关注详情输入官方 `goods_sign` 并查公开推广信息。响应中的最低拼团价供参考，应用授权待实测。
- 台账按兑现日期和平台、账号、品类统计。给已在平台券包核对的优惠券登记到期时间后，本机会在到期前一天发送站内消息。
- 个人设置、关注、账号别名、核算和台账保存在本机数据库。每个账号有独立的浏览器目录。移除登记后不会删除浏览器文件，移除前请先退出平台账号。数据库文件没有应用层加密，请保护本机 Windows 用户和文件访问权限。
- 云端只采集公开优惠。项目没有公网管理页。用 Git Bash 按外部 ecs-cli 交接说明设置当前会话的 ECS_SESSION，运行 `bash scripts/ecs-tunnel.sh` 并保持终端开启。增加 `--watch` 可在连接中断后自动重连。系统设置中可立即同步，或勾选随本机采集同步，默认关闭。中断隧道不影响本机采集。
- 云端运行 `server/collector.ts` 的独立构建。已有部署时，在 Git Bash 中运行 `node scripts/cloud-build.mjs` 和 `bash scripts/ecs-switch.sh --publish`。用 `bash scripts/ecs-switch.sh --rollback` 切回上一版。这些命令会短暂停止公开采集容器并保存该服务的 SQLite 快照。操作前按交接约定设置 ECS_SESSION。实测结果见[实施记录](docs/实施记录.md)。

[访谈决策](docs/重构访谈.md) · [术语](CONTEXT.md) · [上游代码来源](THIRD_PARTY.md)
