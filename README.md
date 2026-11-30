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

## 软件更新

Windows 安装版在启动时后台检查并下载新版。打开「设置 → 软件更新」可以查看当前版本、下载进度或手动检查。下载完成后点击「重启更新」，桌格会保存待办和计时进度，重启后可继续暂停的番茄钟。

发布新版本时，用 `npm version <版本号> --no-git-tag-version` 更新版本号，再运行 `npm run dist`。将同一次构建生成的 `deskgrid-<版本>-x64-setup.exe`、对应的 `.blockmap` 和 `latest.yml` 一起上传到版本号匹配的正式 [GitHub Release](https://github.com/lizejiong/deskgrid-workbench/releases)，例如 `v0.1.1`。提供给用户的 Windows 安装包建议在打包时签名，后续版本沿用同一发布者身份，以便更新器校验签名。 [Windows 签名配置](https://www.electron.build/v26/docs/features/code-signing/code-signing-win/)

已经安装 `0.1.0` 的用户需要手动安装首个带更新器的版本 `0.1.1`，之后可从应用内安装更高版本。
