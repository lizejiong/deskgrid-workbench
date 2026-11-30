import type { AppUpdater } from 'electron-updater'
import type { ActionResult, UpdateState, UpdateView } from '../shared/model'

type UpdateClient = Pick<AppUpdater,
  'allowPrerelease' | 'autoDownload' | 'autoInstallOnAppQuit' | 'disableWebInstaller' |
  'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall'
> & {
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): void
  on(event: 'error', listener: () => void): void
}

export function createUpdates(updater: UpdateClient | null, currentVersion: string, onChange: () => void) {
  let state: UpdateState = { status: updater ? 'idle' : 'unavailable' }

  function setState(next: UpdateState): void {
    state = next
    onChange()
  }

  function installFailed(): void {
    if (state.status === 'installing') {
      setState({ status: 'ready', version: state.version, installFailed: true })
    }
  }

  if (updater) {
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.allowPrerelease = false
    updater.disableWebInstaller = true
    updater.on('download-progress', ({ percent }) => {
      if (state.status !== 'downloading' || !Number.isFinite(percent)) return
      const rounded = Math.floor(Math.max(0, Math.min(100, percent)))
      if (rounded !== state.percent) setState({ ...state, percent: rounded })
    })
    updater.on('error', installFailed)
  }

  async function check(): Promise<void> {
    if (!updater || !['idle', 'current', 'failed'].includes(state.status)) return

    let failureMessage = '暂时无法检查更新，请稍后重试。'
    setState({ status: 'checking' })
    try {
      const result = await updater.checkForUpdates()
      if (!result?.isUpdateAvailable) {
        setState({ status: result ? 'current' : 'unavailable' })
        return
      }

      const { version } = result.updateInfo
      failureMessage = '更新下载失败，请重试。'
      setState({ status: 'downloading', version, percent: 0 })
      await updater.downloadUpdate(result.cancellationToken)
      setState({ status: 'ready', version })
    } catch (error) {
      console.error('DeskGrid update failed', error)
      setState({ status: 'failed', message: failureMessage })
    }
  }

  function install(prepareQuit: () => boolean): ActionResult {
    if (!updater || state.status !== 'ready') return { ok: false, message: '更新尚未准备好。' }
    if (!prepareQuit()) return { ok: false, code: 'storage', message: '当前进度尚未保存，请重试更新。' }

    setState({ status: 'installing', version: state.version })
    try {
      updater.quitAndInstall(true, true)
    } catch (error) {
      console.error('DeskGrid update installer failed to start', error)
      installFailed()
    }
    return { ok: true }
  }

  return {
    view: (): UpdateView => ({ currentVersion, state }),
    get installing() { return state.status === 'installing' },
    check,
    install
  }
}
