import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import {
  initialState,
  isDurations,
  localDay,
  type ActionResult,
  type FocusRound,
  type ModelCommand,
  type ModelView,
  type Phase,
  type Point,
  type StoredState,
  type Task,
  type TaskReference
} from '../shared/model'
import type { StateStorage } from './storage'

export interface Clock {
  wall: () => number
  monotonic: () => number
}

const systemClock: Clock = { wall: Date.now, monotonic: () => performance.now() }
const minute = 60_000
const undoLifetime = 10_000
const success: ActionResult = { ok: true }
const stale: ActionResult = { ok: false, code: 'stale', message: '计时状态已更新，请重新操作。' }
const readFailure: ActionResult = { ok: false, code: 'storage', message: '无法读取本机数据。' }
const writeFailure: ActionResult = { ok: false, code: 'storage', message: '无法保存更改，请重试。' }
const taskMissing: ActionResult = { ok: false, message: '这条待办已移除。' }

type ClockReading = { wall: number; monotonic: number }
type UndoEntry = { task: Task; until: number }
type StageEnded = (phase: Phase, next: Phase) => void

export class Workbench {
  private state = initialState()
  private revision = 0
  private deadline: number | null = null
  private interrupted = false
  private storageProblem: ModelView['storageProblem'] = null
  private pendingSave = false
  private pendingRound: FocusRound | null = null
  private readonly undoEntries = new Map<string, UndoEntry>()
  private lastTick = ''

  constructor(
    private readonly storage: StateStorage,
    private readonly onStageEnded: StageEnded = () => {},
    private readonly clock: Clock = systemClock
  ) {
    this.load()
  }

  get floatingPosition(): Point | null {
    return this.state.floatingPosition
  }

  rememberFloatingPosition(position: Point): void {
    if (this.storageProblem === 'read') return
    const previous = this.state.floatingPosition
    if (previous?.x === position.x && previous.y === position.y) return
    this.automaticUpdate({ ...this.state, floatingPosition: position })
  }

  tick(): boolean {
    const reading = this.readClock()
    this.settle(reading)
    this.expireUndo(reading.monotonic)
    const key = [
      this.revision, this.secondsLeft(reading.monotonic), localDay(reading.wall), this.undoEntries.size
    ].join('|')
    if (this.lastTick === key) return false
    this.lastTick = key
    return true
  }

  view(): ModelView {
    const { stage, tasks, durations, rounds, lastResult } = this.state
    const today = localDay(this.clock.wall())
    const task = stage.status === 'ready'
      ? stage.phase === 'focus' ? this.selectedTask() : null
      : stage.task

    return {
      tasks,
      durations,
      todayRounds: rounds.filter((round) => round.localDay === today).length,
      undoDeletions: [...this.undoEntries.values()].map(({ task: { id, title } }) => ({ id, title })),
      timer: {
        phase: stage.phase,
        status: stage.status,
        revision: this.revision,
        totalSeconds: stage.status === 'ready' ? durations[stage.phase] * 60 : stage.durationMs / 1000,
        remainingSeconds: this.secondsLeft(this.clock.monotonic()),
        task: task ? { id: task.id, title: task.title, deleted: !tasks.some(({ id }) => id === task.id) } : null,
        lastResult,
        interrupted: this.interrupted
      },
      storageProblem: this.storageProblem,
      pendingSave: this.pendingSave
    }
  }

  execute(command: ModelCommand): ActionResult {
    if (command.type === 'retry-storage') {
      return this.storageProblem === 'read' ? this.load() : this.save(this.state)
    }
    if (this.storageProblem === 'read') return readFailure

    const reading = this.readClock()
    this.settle(reading)
    this.expireUndo(reading.monotonic)
    if ('revision' in command && command.revision !== this.revision) return stale

    switch (command.type) {
      case 'add-task': {
        const title = command.title.trim()
        if (!title) return { ok: false, message: '请输入待办标题。' }
        const task = { id: randomUUID(), title, createdAt: reading.wall, completedAt: null }
        return this.save({ ...this.state, tasks: [task, ...this.state.tasks] })
      }
      case 'edit-task': {
        const title = command.title.trim()
        if (!title) return { ok: false, message: '请输入待办标题。' }
        return this.changeTask(command.id, (task) => ({ ...task, title }))
      }
      case 'complete-task':
        return this.changeTask(command.id, (task) => ({
          ...task,
          completedAt: command.completed ? task.completedAt ?? reading.wall : null
        }))
      case 'delete-task': {
        const task = this.state.tasks.find(({ id }) => id === command.id)
        if (!task) return taskMissing
        const next = {
          ...this.state,
          tasks: this.state.tasks.filter(({ id }) => id !== command.id)
        }
        const result = this.save(this.withValidSelection(next))
        if (result.ok) this.undoEntries.set(task.id, { task, until: this.clock.monotonic() + undoLifetime })
        return result
      }
      case 'undo-delete': {
        const entry = this.undoEntries.get(command.id)
        if (!entry) return { ok: false, message: '这条待办的撤销时间已结束。' }
        const result = this.save({ ...this.state, tasks: [entry.task, ...this.state.tasks] })
        if (result.ok) this.undoEntries.delete(command.id)
        return result
      }
      case 'set-durations': {
        if (!isDurations(command.durations)) return { ok: false, message: '请输入有效的分钟数。' }
        const { focus, shortBreak, longBreak } = command.durations
        return this.save({ ...this.state, durations: { focus, shortBreak, longBreak } })
      }
      case 'select-phase':
        return this.state.stage.status === 'ready' ? this.setReady(command.phase) : stale
      case 'link-task': {
        if (this.state.stage.status !== 'ready' || this.state.stage.phase !== 'focus') return stale
        if (command.taskId !== null && !this.availableTask(command.taskId)) {
          return { ok: false, message: '请关联一条未完成的待办。' }
        }
        return this.save({ ...this.state, selectedTaskId: command.taskId })
      }
      case 'control-timer':
        return this.control(command.operation, reading)
    }
  }

  pauseForSleep(): void {
    const reading = this.readClock()
    this.settle(reading)
    const stage = this.state.stage
    if (stage.status !== 'running') return
    const remainingMs = this.remaining(reading.monotonic)
    this.deadline = null
    this.automaticUpdate({ ...this.state, stage: { ...stage, status: 'paused', remainingMs } })
  }

  prepareQuit(): boolean {
    this.pauseForSleep()
    return !this.pendingSave || this.save(this.state).ok
  }

  private load(): ActionResult {
    let stored: StoredState
    try {
      stored = this.storage.read()
    } catch {
      this.storageProblem = 'read'
      return readFailure
    }
    this.storageProblem = null
    this.replace(this.withValidSelection(stored))
    if (stored.stage.status === 'running') {
      this.interrupted = true
      return this.automaticUpdate(this.withValidSelection({
        ...stored,
        stage: { phase: stored.stage.phase, status: 'ready' },
        lastResult: null
      }))
    }
    return success
  }

  private save(candidate: StoredState): ActionResult {
    if (this.storageProblem === 'read') return readFailure
    const round = this.pendingRound
    const next = round && !candidate.rounds.some(({ id }) => id === round.id)
      ? { ...candidate, rounds: [...candidate.rounds, round] }
      : candidate
    try {
      this.storage.write(next)
    } catch {
      this.storageProblem = 'write'
      return writeFailure
    }
    this.replace(next)
    this.storageProblem = null
    this.pendingSave = false
    this.pendingRound = null
    return success
  }

  private replace(next: StoredState): void {
    if (this.state.stage !== next.stage ||
        this.state.selectedTaskId !== next.selectedTaskId ||
        (next.stage.status === 'ready' && this.state.durations[next.stage.phase] !== next.durations[next.stage.phase])) {
      this.revision += 1
    }
    this.state = next
  }

  private automaticUpdate(next: StoredState): ActionResult {
    this.replace(next)
    this.pendingSave = true
    return this.save(next)
  }

  private control(operation: 'start' | 'pause' | 'resume' | 'reset', reading: ClockReading): ActionResult {
    const stage = this.state.stage
    switch (operation) {
      case 'start': {
        if (stage.status !== 'ready') return stale
        const durationMs = this.state.durations[stage.phase] * minute
        const selected = stage.phase === 'focus' ? this.selectedTask() : null
        const task = selected ? { id: selected.id, title: selected.title } : null
        const result = this.save({
          ...this.state,
          stage: { phase: stage.phase, status: 'running', durationMs, remainingMs: durationMs, id: randomUUID(), task },
          lastResult: null
        })
        if (result.ok) {
          this.deadline = reading.monotonic + durationMs
          this.interrupted = false
        }
        return result
      }
      case 'pause': {
        if (stage.status !== 'running') return stale
        const remainingMs = this.remaining(reading.monotonic)
        const result = this.save({ ...this.state, stage: { ...stage, status: 'paused', remainingMs } })
        if (result.ok) this.deadline = null
        return result
      }
      case 'resume': {
        if (stage.status !== 'paused') return stale
        const result = this.save({ ...this.state, stage: { ...stage, status: 'running' } })
        if (result.ok) this.deadline = reading.monotonic + stage.remainingMs
        return result
      }
      case 'reset':
        return this.setReady(stage.phase)
    }
  }

  private setReady(phase: Phase): ActionResult {
    const result = this.save(this.withValidSelection({
      ...this.state,
      stage: { phase, status: 'ready' },
      lastResult: null
    }))
    if (result.ok) {
      this.deadline = null
      this.interrupted = false
    }
    return result
  }

  private settle(reading: ClockReading): void {
    const { stage, rounds } = this.state
    if (stage.status !== 'running' || this.deadline === null || reading.monotonic < this.deadline) return

    const completedAt = Math.round(reading.wall - (reading.monotonic - this.deadline))
    const nextPhase: Phase = stage.phase === 'focus'
      ? (rounds.length + 1) % 4 === 0 ? 'longBreak' : 'shortBreak'
      : 'focus'
    this.deadline = null
    if (stage.phase === 'focus') {
      this.pendingRound = { id: stage.id, completedAt, localDay: localDay(completedAt), task: stage.task }
    }
    this.automaticUpdate(this.withValidSelection({
      ...this.state,
      stage: { phase: nextPhase, status: 'ready' },
      lastResult: { phase: stage.phase, completedAt }
    }))
    this.onStageEnded(stage.phase, nextPhase)
  }

  private changeTask(id: string, change: (task: Task) => Task): ActionResult {
    if (!this.state.tasks.some((task) => task.id === id)) return taskMissing
    const tasks = this.state.tasks.map((task) => task.id === id ? change(task) : task)
    return this.save(this.withValidSelection({ ...this.state, tasks }))
  }

  private availableTask(id: string): Task | null {
    return this.state.tasks.find((task) => task.id === id && task.completedAt === null) ?? null
  }

  private selectedTask(): TaskReference | null {
    return this.state.selectedTaskId ? this.availableTask(this.state.selectedTaskId) : null
  }

  private withValidSelection(value: StoredState): StoredState {
    if (value.stage.status !== 'ready' || value.selectedTaskId === null) return value
    const exists = value.tasks.some((task) => task.id === value.selectedTaskId && task.completedAt === null)
    return exists ? value : { ...value, selectedTaskId: null }
  }

  private expireUndo(monotonic: number): void {
    for (const [id, entry] of this.undoEntries) {
      if (entry.until <= monotonic) this.undoEntries.delete(id)
    }
  }

  private remaining(monotonic: number): number {
    const { stage } = this.state
    if (stage.status === 'ready') return this.state.durations[stage.phase] * minute
    if (stage.status === 'running' && this.deadline !== null) {
      return Math.max(0, this.deadline - monotonic)
    }
    return stage.remainingMs
  }

  private secondsLeft(monotonic: number): number {
    return Math.ceil(this.remaining(monotonic) / 1000)
  }

  private readClock(): ClockReading {
    return { wall: this.clock.wall(), monotonic: this.clock.monotonic() }
  }
}
