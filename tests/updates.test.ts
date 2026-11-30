import { EventEmitter } from 'node:events'
import type { UpdateCheckResult } from 'electron-updater'
import { expect, test, vi } from 'vitest'
import { createUpdates } from '../src/main/updates'

const updateInfo = {
  version: '0.1.2', files: [], path: 'installer.exe', sha512: 'checksum', releaseDate: '2026-11-29T12:00:00Z'
}
const newRelease: UpdateCheckResult = { isUpdateAvailable: true, updateInfo, versionInfo: updateInfo }

function setup() {
  const events = new EventEmitter<{ error: [Error]; 'download-progress': [{ percent: number }] }>()
  const updater = {
    allowPrerelease: true,
    autoDownload: true,
    autoInstallOnAppQuit: true,
    disableWebInstaller: false,
    checkForUpdates: vi.fn<() => Promise<UpdateCheckResult | null>>().mockResolvedValue(newRelease),
    downloadUpdate: vi.fn<() => Promise<string[]>>().mockResolvedValue(['installer.exe']),
    quitAndInstall: vi.fn(),
    on: events.on.bind(events)
  }
  const onChange = vi.fn()
  const updates = createUpdates(updater, '0.1.1', onChange)
  return { updater, updates, events, onChange }
}

test('checks once and downloads in the background without installing on normal quit', async () => {
  const { updater, updates, events, onChange } = setup()
  let finishDownload!: (files: string[]) => void
  updater.downloadUpdate.mockReturnValueOnce(new Promise((resolve) => { finishDownload = resolve }))

  const checking = updates.check()
  await updates.check()
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
  expect(updater.downloadUpdate).toHaveBeenCalledTimes(1)
  expect(updater).toMatchObject({
    allowPrerelease: false, autoDownload: false, autoInstallOnAppQuit: false, disableWebInstaller: true
  })

  events.emit('download-progress', { percent: 41.6 })
  expect(updates.view()).toEqual({
    currentVersion: '0.1.1', state: { status: 'downloading', version: '0.1.2', percent: 41 }
  })
  expect(onChange).toHaveBeenCalledTimes(3)
  events.emit('download-progress', { percent: 41.8 })
  expect(onChange).toHaveBeenCalledTimes(3)

  finishDownload(['installer.exe'])
  await checking
  await updates.check()
  expect(updates.view().state).toEqual({ status: 'ready', version: '0.1.2' })
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
  expect(updater.quitAndInstall).not.toHaveBeenCalled()
})

test('can retry after a network error or a failed download', async () => {
  const { updater, updates } = setup()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
    await updates.check()
    expect(updates.view().state).toEqual({ status: 'failed', message: '暂时无法检查更新，请稍后重试。' })

    updater.downloadUpdate.mockRejectedValueOnce(new Error('disconnected'))
    await updates.check()
    expect(updates.view().state).toEqual({ status: 'failed', message: '更新下载失败，请重试。' })

    updater.checkForUpdates.mockResolvedValueOnce({ ...newRelease, isUpdateAvailable: false })
    await updates.check()
    expect(updates.view().state).toEqual({ status: 'current' })
  } finally {
    log.mockRestore()
  }
})

test('blocks installation until local data is saved and allows a failed installer launch to be retried', async () => {
  const { updater, updates, events } = setup()
  const prepare = vi.fn().mockReturnValue(false)
  expect(updates.install(prepare).ok).toBe(false)
  expect(prepare).not.toHaveBeenCalled()

  await updates.check()
  expect(updates.install(prepare)).toMatchObject({ ok: false, code: 'storage' })
  expect(updates.installing).toBe(false)
  expect(updater.quitAndInstall).not.toHaveBeenCalled()

  prepare.mockReturnValue(true)
  updater.quitAndInstall.mockImplementationOnce(() => {
    expect(updates.installing).toBe(true)
    events.emit('error', new Error('installer launch failed'))
  })
  updates.install(prepare)
  expect(updates.installing).toBe(false)
  expect(updates.view().state).toEqual({ status: 'ready', version: '0.1.2', installFailed: true })

  expect(updates.install(prepare).ok).toBe(true)
  expect(updates.install(prepare).ok).toBe(false)
  expect(updater.quitAndInstall).toHaveBeenCalledTimes(2)
  expect(updater.quitAndInstall).toHaveBeenLastCalledWith(true, true)
})
