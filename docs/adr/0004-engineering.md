---
status: accepted
---

# 用项目内锁定的开发工具构建独立网页和便携包

旧版围绕宿主的构建时限和依赖限制设计，独立版本需要可重复构建和端到端测试。2026-12-15 第三轮访谈确认解除旧版依赖限制，优先复用成熟组件，并承担版本升级、打包与兼容性测试的维护成本。

开发采用 Git、pnpm、TypeScript、ESLint、Prettier。前端采用 React 19、Vite、Tailwind CSS、shadcn/ui 和 ECharts，后端采用 Node.js 24、Fastify、Zod、SQLite 和 Drizzle ORM。公开网页解析使用 Cheerio，浏览器操作与端到端测试使用 Playwright，单元测试使用 Vitest。确有需要时可增加独立的 Python 采集模块。

源码支持安装、开发、构建与测试。Windows 便携包自带所需运行环境，提供启动和停止入口，个人用户无需另装 Node.js 或 Python。宿主 SDK、全局打包器和临时下载的类型检查器不再作为构建前提。
