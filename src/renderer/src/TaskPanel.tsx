import { useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Link2, ListTodo, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Task } from '../../shared/model'
import type { RunAction } from './connection'
import styles from './TaskPanel.module.css'

interface TaskPanelProps {
  tasks: Task[]
  linkedId: string | null
  canLink: boolean
  onLink: (id: string) => void
  run: RunAction
}

export function TaskPanel({ tasks, linkedId, canLink, onLink, run }: TaskPanelProps) {
  const [title, setTitle] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const capture = useRef<HTMLInputElement>(null)
  const pending = tasks.filter((task) => task.completedAt === null)
    .sort((a, b) => b.createdAt - a.createdAt)
  const completed = tasks.filter((task) => task.completedAt !== null)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))

  async function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    if (!title.trim()) {
      setInvalid(true)
      capture.current?.focus()
      return
    }
    const submitted = title
    setSaving(true)
    await run({ type: 'add-task', title: submitted }, () => {
      setTitle((current) => current === submitted ? '' : current)
      capture.current?.focus()
    })
    setSaving(false)
  }

  function renderTask(task: Task) {
    return (
      <TaskRow
        key={task.id}
        task={task}
        editing={editingId === task.id}
        setEditing={(value) => setEditingId(value ? task.id : null)}
        linked={linkedId === task.id}
        canLink={canLink}
        onLink={onLink}
        run={run}
      />
    )
  }

  return (
    <section className={'panel ' + styles.tasks} aria-labelledby="tasks-heading">
      <header className="panelHeading">
        <h1 id="tasks-heading">待办</h1>
        <span className={styles.count}>{pending.length} 项未完成</span>
      </header>

      <form className={styles.capture} aria-label="快速新增待办" onSubmit={(event) => void addTask(event)}>
        <input
          ref={capture}
          type="text"
          aria-label="待办标题"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? 'new-task-error' : undefined}
          placeholder="添加一条待办"
          value={title}
          autoComplete="off"
          onChange={(event) => { setTitle(event.target.value); setInvalid(false) }}
        />
        <button
          className="primaryButton"
          type="submit"
          aria-label="添加待办"
          title="添加待办"
          disabled={saving}
        >
          <Plus size={19} aria-hidden="true" />
          <span>添加</span>
        </button>
      </form>
      {invalid && <p className="fieldError" role="alert" id="new-task-error">请输入待办标题。</p>}

      {pending.length > 0 ? (
        <ul className={styles.items} aria-label="未完成待办">{pending.map(renderTask)}</ul>
      ) : (
        <div className={styles.empty}>
          <span aria-hidden="true"><ListTodo size={23} strokeWidth={1.5} /></span>
          <p>暂无未完成待办</p>
        </div>
      )}

      {completed.length > 0 && (
        <details className={styles.completed} open>
          <summary>
            <ChevronDown size={15} aria-hidden="true" />
            已完成 <span className={styles.count}>{completed.length}</span>
          </summary>
          <ul className={styles.items} aria-label="已完成待办">{completed.map(renderTask)}</ul>
        </details>
      )}
    </section>
  )
}

interface TaskRowProps extends Pick<TaskPanelProps, 'canLink' | 'onLink' | 'run'> {
  task: Task
  editing: boolean
  setEditing: (value: boolean) => void
  linked: boolean
}

function TaskRow({ task, editing, setEditing, linked, canLink, onLink, run }: TaskRowProps) {
  const done = task.completedAt !== null
  return (
    <li className={styles.row} data-completed={done}>
      {editing ? (
        <TaskEditor task={task} run={run} close={() => setEditing(false)} />
      ) : (
        <>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={done}
              onChange={(event) => void run({ type: 'complete-task', id: task.id, completed: event.target.checked })}
            />
            <span>{task.title}</span>
          </label>
          <div className={styles.actions}>
            {!done && (
              <button
                type="button"
                className="iconButton"
                aria-label={'关联待办「' + task.title + '」'}
                title="关联到专注计时"
                aria-pressed={linked}
                disabled={!canLink}
                onClick={() => onLink(task.id)}
              >
                <Link2 size={16} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="iconButton"
              aria-label={'编辑「' + task.title + '」'}
              title="编辑待办"
              onClick={() => setEditing(true)}
            >
              <Pencil size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="iconButton"
              aria-label={'删除「' + task.title + '」'}
              title="删除待办"
              onClick={() => void run({ type: 'delete-task', id: task.id })}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </li>
  )
}

function TaskEditor({ task, run, close }: { task: Task; run: RunAction; close: () => void }) {
  const [title, setTitle] = useState(task.title)
  const [invalid, setInvalid] = useState(false)
  const [saving, setSaving] = useState(false)
  const errorId = 'edit-task-' + task.id

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    if (!title.trim()) {
      setInvalid(true)
      return
    }
    setSaving(true)
    await run({ type: 'edit-task', id: task.id, title }, close)
    setSaving(false)
  }

  return (
    <form className={styles.editor} aria-label="编辑待办" onSubmit={(event) => void save(event)}>
      <div className={styles.editorControls}>
        <input
          type="text"
          autoFocus
          aria-label="编辑待办标题"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          value={title}
          onChange={(event) => { setTitle(event.target.value); setInvalid(false) }}
          onKeyDown={(event) => { if (event.key === 'Escape') close() }}
        />
        <button type="submit" className="iconButton" aria-label="保存待办" title="保存待办" disabled={saving}>
          <Check size={18} aria-hidden="true" />
        </button>
        <button type="button" className="iconButton" aria-label="取消编辑" title="取消编辑" onClick={close}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      {invalid && <p className="fieldError" role="alert" id={errorId}>请输入待办标题。</p>}
    </form>
  )
}
