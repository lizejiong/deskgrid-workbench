import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import type { ActionResult, AppSnapshot, Command, DeskGridBridge } from '../../shared/model'

declare global {
  interface Window {
    deskGrid: DeskGridBridge
  }
}

export type RunAction = (command: Command, afterSave?: () => void) => Promise<boolean>

export interface Feedback {
  message: string
  retry?: () => void
  dismiss?: () => void
}

export function useConnection() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null)
  const [connectionFailed, setConnectionFailed] = useState(false)
  const [failedAction, setFailedAction] = useState<{
    message: string
    retryable: boolean
    command: Command
    afterSave?: () => void
  } | null>(null)

  const accept = useCallback((next: AppSnapshot) => {
    setSnapshot((current) => current && current.sequence >= next.sequence ? current : next)
    setConnectionFailed(false)
  }, [])

  const reload = useCallback(async () => {
    try {
      accept(await window.deskGrid.snapshot())
    } catch {
      setConnectionFailed(true)
    }
  }, [accept])

  useEffect(() => {
    const unsubscribe = window.deskGrid?.subscribe(accept)
    void reload()
    return unsubscribe
  }, [accept, reload])

  const theme = snapshot?.theme
  useLayoutEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme
  }, [theme])

  const run: RunAction = useCallback(async (command: Command, afterSave?) => {
    let result: ActionResult
    try {
      result = await window.deskGrid.execute(command)
    } catch {
      result = { ok: false, message: '暂时无法连接到桌格。' }
    }
    if (result.ok) {
      setFailedAction(null)
      afterSave?.()
      return true
    }
    setFailedAction({
      message: result.message,
      retryable: result.code === 'storage',
      command,
      afterSave
    })
    return false
  }, [])

  let feedback: Feedback | undefined
  if (failedAction) {
    feedback = {
      message: failedAction.message,
      retry: failedAction.retryable ? () => { void run(failedAction.command, failedAction.afterSave) } : undefined,
      dismiss: () => setFailedAction(null)
    }
  } else if (snapshot?.storageProblem) {
    feedback = {
      message: snapshot.storageProblem === 'read'
        ? '无法读取本机数据，原有文件已保留。'
        : snapshot.pendingSave ? '最新状态尚未保存。' : '本机数据保存失败。',
      retry: () => { void run({ type: 'retry-storage' }) }
    }
  }

  return { snapshot, connectionFailed, reload, run, feedback }
}
