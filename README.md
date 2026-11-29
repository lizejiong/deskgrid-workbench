# 桌格

面向 Windows 11 的本机离线工具。桌格提供待办、番茄钟和桌面倒计时浮窗。在使用其他软件时，可以从浮窗查看剩余时间，开始、暂停或继续同一个番茄钟。

关闭主窗口后，桌格收进系统托盘。托盘菜单可以恢复主窗口、切换浮窗或退出应用。任务和计时记录保存在本机。

## 本地开发

桌格使用 Electron、React、Vite 和 TypeScript。开发环境使用 Node.js 24 LTS，或 Node.js 22.12 及更新的 22.x 版本。

```powershell
npm ci
npm run dev
```

使用 `npm test` 运行逻辑回归测试。使用 `npm run dist` 在 `dist` 目录生成 Windows x64 安装包。

首版功能、界面和验收标准见 [产品需求文档](PRD.md)。
