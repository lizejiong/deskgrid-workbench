import { useState, type FormEvent } from 'react'
import {
  durationLimits, isDuration, phaseLabels, phases, type Durations, type Phase, type UpdateState, type UpdateView
} from '../../shared/model'
import type { RunAction } from './connection'
import styles from './SettingsPanel.module.css'

export function SettingsPanel({ durations, update, run }: { durations: Durations; update: UpdateView; run: RunAction }) {
  return (
    <div className={styles.settings}>
      <DurationPanel durations={durations} run={run} />
      <UpdatePanel update={update} run={run} />
    </div>
  )
}

function DurationPanel({ durations, run }: { durations: Durations; run: RunAction }) {
  const [values, setValues] = useState<Record<Phase, string>>({
    focus: String(durations.focus),
    shortBreak: String(durations.shortBreak),
    longBreak: String(durations.longBreak)
  })
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setAttempted(true)
    if (phases.some((phase) => !isDuration(phase, Number(values[phase])))) return
    setSaving(true)
    await run({
      type: 'set-durations',
      durations: { focus: Number(values.focus), shortBreak: Number(values.shortBreak), longBreak: Number(values.longBreak) }
    }, () => { setAttempted(false); setSaved(true) })
    setSaving(false)
  }

  return (
    <section className="panel" aria-labelledby="settings-heading">
      <header className="panelHeading"><h1 id="settings-heading">计时设置</h1></header>
      <form className={styles.form} aria-label="计时设置" noValidate onSubmit={(event) => void submit(event)}>
        {phases.map((phase) => {
          const invalid = attempted && !isDuration(phase, Number(values[phase]))
          const errorId = 'duration-error-' + phase
          return (
            <div key={phase}>
              <div className={styles.field}>
                <label htmlFor={'duration-' + phase}>{phaseLabels[phase]}时长</label>
                <input
                  id={'duration-' + phase}
                  type="number"
                  min={1}
                  max={durationLimits[phase]}
                  step={1}
                  value={values[phase]}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? errorId : undefined}
                  onChange={(event) => {
                    const value = event.target.value
                    setValues((current) => ({ ...current, [phase]: value }))
                    setSaved(false)
                  }}
                />
                <span>分钟</span>
              </div>
              {invalid && (
                <p className="fieldError" role="alert" id={errorId}>
                  请输入 1–{durationLimits[phase]} 的整数分钟数。
                </p>
              )}
            </div>
          )
        })}
        <div className={styles.actions}>
          <button type="submit" className="primaryButton" disabled={saving}>保存设置</button>
          {saved && <span role="status">已保存</span>}
        </div>
      </form>
    </section>
  )
}

function updateMessage(state: UpdateState): string {
  switch (state.status) {
    case 'unavailable': return 'Windows 安装版支持自动更新。'
    case 'idle': return '可检查新版本。'
    case 'checking': return '正在检查更新…'
    case 'current': return '已是最新版本。'
    case 'downloading': return `正在下载 v${state.version}…`
    case 'ready': return state.installFailed ? '安装未启动，请重试。' : `v${state.version} 已下载。`
    case 'installing': return '正在重启并安装更新…'
    case 'failed': return state.message
  }
}

function UpdatePanel({ update, run }: { update: UpdateView; run: RunAction }) {
  const { currentVersion, state } = update
  const hasInstaller = state.status === 'ready' || state.status === 'installing'
  const checking = state.status === 'checking' || state.status === 'downloading'

  return (
    <section className="panel" aria-labelledby="updates-heading">
      <header className={'panelHeading ' + styles.updateHeading}>
        <h2 id="updates-heading">软件更新</h2>
        <span>当前版本 v{currentVersion}</span>
      </header>
      <div className={styles.updateRow}>
        <p role="status">{updateMessage(state)}</p>
        {hasInstaller ? (
          <button
            type="button"
            className="primaryButton"
            disabled={state.status === 'installing'}
            onClick={() => void run({ type: 'install-update' })}
          >重启更新</button>
        ) : state.status !== 'unavailable' && (
          <button
            type="button"
            className="quietButton"
            disabled={checking}
            onClick={() => void run({ type: 'check-update' })}
          >检查更新</button>
        )}
      </div>
      {state.status === 'downloading' && (
        <div className={styles.download}>
          <progress aria-label="更新下载进度" max={100} value={state.percent} />
          <span aria-hidden="true">{state.percent}%</span>
        </div>
      )}
    </section>
  )
}
