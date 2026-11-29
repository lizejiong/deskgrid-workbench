import { Pause, PictureInPicture2, Play, RotateCcw, Timer, X } from 'lucide-react'
import {
  formatCountdown,
  phaseLabels,
  phases,
  type AppSnapshot,
  type TimerOperation,
  type TimerView
} from '../../shared/model'
import type { Feedback, RunAction } from './connection'
import styles from './TimerPanel.module.css'

function mainOperation(timer: TimerView): TimerOperation {
  if (timer.status === 'running') return 'pause'
  if (timer.status === 'paused') return 'resume'
  return 'start'
}

function operationLabel(timer: TimerView): string {
  if (timer.status === 'running') return '暂停'
  if (timer.status === 'paused') return '继续'
  return '开始' + phaseLabels[timer.phase]
}

function phaseStatus(timer: TimerView): string {
  if (timer.interrupted) return '上次' + phaseLabels[timer.phase] + '已中断'
  if (timer.lastResult) return phaseLabels[timer.lastResult.phase] + '已结束 · ' + phaseLabels[timer.phase] + '已就绪'
  if (timer.status === 'paused') return phaseLabels[timer.phase] + '已暂停'
  if (timer.status === 'running') return phaseLabels[timer.phase] + '中'
  return phaseLabels[timer.phase] + '待开始'
}

function control(run: RunAction, timer: TimerView, operation: TimerOperation) {
  return run({ type: 'control-timer', operation, revision: timer.revision })
}

export function TimerPanel({ state, run }: { state: AppSnapshot; run: RunAction }) {
  const { timer } = state
  const pending = state.tasks.filter((task) => task.completedAt === null)
    .sort((a, b) => b.createdAt - a.createdAt)
  const phase = phaseLabels[timer.phase]
  const progress = 1 - timer.remainingSeconds / timer.totalSeconds
  const ActionIcon = timer.status === 'running' ? Pause : Play
  const isReady = timer.status === 'ready'
  const floatLabel = state.floatVisible ? '隐藏倒计时浮窗' : '显示倒计时浮窗'

  return (
    <section className={'panel ' + styles.timerPanel} aria-labelledby="timer-heading">
      <header className="panelHeading">
        <h1 id="timer-heading">番茄钟</h1>
        <button
          type="button"
          className={'quietButton ' + styles.floatToggle}
          aria-label={floatLabel}
          title={floatLabel}
          aria-pressed={state.floatVisible}
          onClick={() => void run({ type: 'show-float', visible: !state.floatVisible })}
        >
          <PictureInPicture2 size={16} aria-hidden="true" />
          <span>桌面浮窗</span>
        </button>
      </header>

      <div className={styles.face}>
        <div className={styles.phases} role="group" aria-label="计时阶段">
          {phases.map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={option === timer.phase}
              disabled={!isReady}
              onClick={() => void run({ type: 'select-phase', phase: option, revision: timer.revision })}
            >
              {phaseLabels[option]}
            </button>
          ))}
        </div>

        <div className={styles.readout}>
          <output className={styles.time} role="timer" aria-label="剩余时间" aria-live="off">
            {formatCountdown(timer.remainingSeconds)}
          </output>
          <p className={styles.phaseStatus} role="status">{phaseStatus(timer)}</p>
          <div className={styles.progress} aria-hidden="true">
            <span style={{ width: Math.max(0, progress * 100) + '%' }} />
          </div>
        </div>

        <div className={styles.association}>
          {timer.phase === 'focus' && (isReady ? (
            <label>
              <span>关联待办</span>
              <select
                value={timer.task?.id ?? ''}
                onChange={(event) => void run({
                  type: 'link-task', taskId: event.target.value || null, revision: timer.revision
                })}
              >
                <option value="">独立专注</option>
                {pending.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
              </select>
            </label>
          ) : (
            <p>
              {timer.task ? <>
                <span className={styles.taskTitle} title={timer.task.title}>{timer.task.title}</span>
                {timer.task.deleted && <span>（已删除）</span>}
              </> : '独立专注'}
            </p>
          ))}
        </div>

        <div className={styles.controls} aria-label={phase + '操作'}>
          <button type="button" className="primaryButton" onClick={() => void control(run, timer, mainOperation(timer))}>
            <ActionIcon size={17} aria-hidden="true" />{operationLabel(timer)}
          </button>
          <button type="button" className="quietButton" onClick={() => void control(run, timer, 'reset')}>
            <RotateCcw size={16} aria-hidden="true" />重置
          </button>
        </div>
        <p className={styles.rounds}>今日完成 <strong>{state.todayRounds}</strong> 轮</p>
      </div>
    </section>
  )
}

export function FloatingTimer({ state, run, feedback }: { state: AppSnapshot; run: RunAction; feedback?: Feedback }) {
  const { timer } = state
  const ActionIcon = timer.status === 'running' ? Pause : Play
  return (
    <main className={styles.float} aria-label="桌面倒计时">
      <div className={styles.floatMark} aria-hidden="true"><Timer size={23} strokeWidth={1.75} /></div>
      <div className={styles.floatReadout}>
        <output className={styles.floatTime} role="timer" aria-label="剩余时间" aria-live="off">
          {formatCountdown(timer.remainingSeconds)}
        </output>
        <span className={styles.floatStatus} role="status">{phaseStatus(timer)}</span>
      </div>
      <div className={styles.floatActions}>
        <button
          type="button"
          className={styles.floatAction + ' primaryButton'}
          aria-label={operationLabel(timer)}
          title={operationLabel(timer)}
          disabled={state.storageProblem === 'read'}
          onClick={() => void control(run, timer, mainOperation(timer))}
        >
          <ActionIcon size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="iconButton"
          aria-label="隐藏倒计时浮窗"
          title="隐藏倒计时浮窗"
          onClick={() => void run({ type: 'show-float', visible: false })}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      {feedback && (
        <div className={styles.floatFeedback} role="alert">
          <span>{feedback.message}</span>
          {feedback.retry && <button type="button" className="textButton" onClick={feedback.retry}>重试</button>}
          {feedback.dismiss && (
            <button type="button" className="iconButton" aria-label="关闭提示" onClick={feedback.dismiss}>
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </main>
  )
}
