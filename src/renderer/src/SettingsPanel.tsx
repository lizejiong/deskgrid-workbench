import { useState, type FormEvent } from 'react'
import { durationLimits, isDuration, phaseLabels, phases, type Durations, type Phase } from '../../shared/model'
import type { RunAction } from './connection'
import styles from './SettingsPanel.module.css'

export function SettingsPanel({ durations, run }: { durations: Durations; run: RunAction }) {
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
    <section className={'panel ' + styles.settings} aria-labelledby="settings-heading">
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
