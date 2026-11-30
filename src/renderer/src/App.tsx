import { useState } from 'react'
import { CircleAlert, LayoutGrid, ListTodo, Settings, Timer, X } from 'lucide-react'
import type { AppSnapshot } from '../../shared/model'
import { useConnection, type Feedback, type RunAction } from './connection'
import { SettingsPanel } from './SettingsPanel'
import { TaskPanel } from './TaskPanel'
import { FloatingTimer, TimerPanel } from './TimerPanel'
import styles from './App.module.css'

type Page = 'overview' | 'tasks' | 'timer' | 'settings'

const navigation = [
  { id: 'overview', label: '工作台', Icon: LayoutGrid },
  { id: 'tasks', label: '待办', Icon: ListTodo },
  { id: 'timer', label: '专注', Icon: Timer }
] as const

export function App({ view }: { view: 'main' | 'float' }) {
  const connection = useConnection()
  if (!connection.snapshot) {
    return (
      <div className={styles.loading}>
        <p role="status">{connection.connectionFailed ? '无法打开桌格' : '正在打开桌格…'}</p>
        {connection.connectionFailed && (
          <button type="button" className="primaryButton" onClick={() => void connection.reload()}>重试</button>
        )}
      </div>
    )
  }

  if (view === 'float') {
    return <FloatingTimer state={connection.snapshot} run={connection.run} feedback={connection.feedback} />
  }
  return <MainWindow state={connection.snapshot} run={connection.run} feedback={connection.feedback} />
}

function MainWindow({ state, run, feedback }: { state: AppSnapshot; run: RunAction; feedback?: Feedback }) {
  const [page, setPage] = useState<Page>('overview')
  const canRead = state.storageProblem !== 'read'
  const canLink = state.timer.status === 'ready' && state.timer.phase === 'focus'
  const updateReady = state.update.state.status === 'ready'
  const settingsLabel = updateReady ? '设置，有更新可安装' : '设置'

  function linkTask(taskId: string) {
    void run({ type: 'link-task', taskId, revision: state.timer.revision }, () => {
      if (page === 'tasks') setPage('timer')
    })
  }

  return (
    <div className={styles.shell}>
      <header className={styles.titlebar}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true" />
          <span>桌格</span>
        </div>
        <button
          className={'iconButton ' + styles.settingsButton}
          type="button"
          aria-label={settingsLabel}
          title={settingsLabel}
          aria-current={page === 'settings' ? 'page' : undefined}
          onClick={() => setPage(page === 'settings' ? 'overview' : 'settings')}
        >
          <Settings size={18} aria-hidden="true" />
          {updateReady && <span className={styles.updateDot} aria-hidden="true" />}
        </button>
      </header>

      <div className={styles.workspace}>
        <nav aria-label="工作台导航" className={styles.navigation}>
          {navigation.map(({ id, label, Icon }) => (
            <button
              type="button"
              key={id}
              aria-current={page === id ? 'page' : undefined}
              onClick={() => setPage(id)}
            >
              <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>

        <main className={styles.main} aria-label={navigation.find(({ id }) => id === page)?.label ?? '设置'}>
          {feedback && <FeedbackBanner feedback={feedback} />}
          {state.undoDeletions.length > 0 && (
            <div className={styles.undoList} aria-label="最近删除">
              {state.undoDeletions.map(({ id, title }) => (
                <div key={id} className={styles.undoItem}>
                  <span role="status">已删除「{title}」</span>
                  <button
                    type="button"
                    className="textButton"
                    aria-label={'撤销删除「' + title + '」'}
                    onClick={() => void run({ type: 'undo-delete', id })}
                  >
                    撤销
                  </button>
                </div>
              ))}
            </div>
          )}
          {canRead && (
            <div className={page === 'overview' ? styles.overview : styles.single}>
              {(page === 'overview' || page === 'tasks') && (
                <TaskPanel
                  key="tasks"
                  tasks={state.tasks}
                  linkedId={state.timer.task?.id ?? null}
                  canLink={canLink}
                  onLink={linkTask}
                  run={run}
                />
              )}
              {(page === 'overview' || page === 'timer') && (
                <TimerPanel key="timer" state={state} run={run} />
              )}
              {page === 'settings' && <SettingsPanel durations={state.durations} update={state.update} run={run} />}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

function FeedbackBanner({ feedback }: { feedback: Feedback }) {
  return (
    <div className={styles.feedback} role="alert">
      <CircleAlert size={17} aria-hidden="true" />
      <span>{feedback.message}</span>
      {feedback.retry && <button type="button" className="textButton" onClick={feedback.retry}>重试</button>}
      {feedback.dismiss && (
        <button type="button" className="iconButton" aria-label="关闭提示" onClick={feedback.dismiss}>
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
