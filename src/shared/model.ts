export const phases = ['focus', 'shortBreak', 'longBreak'] as const
export type Phase = (typeof phases)[number]

export const phaseLabels: Record<Phase, string> = {
  focus: '专注',
  shortBreak: '短休息',
  longBreak: '长休息'
}

export type Durations = Record<Phase, number>
export const defaultDurations: Readonly<Durations> = { focus: 25, shortBreak: 5, longBreak: 15 }
export const durationLimits: Record<Phase, number> = { focus: 180, shortBreak: 60, longBreak: 60 }

export interface Task {
  id: string
  title: string
  createdAt: number
  completedAt: number | null
}

export type TaskReference = Pick<Task, 'id' | 'title'>

export type Stage =
  | { phase: Phase; status: 'ready' }
  | {
      phase: Phase
      status: 'running' | 'paused'
      id: string
      durationMs: number
      remainingMs: number
      task: TaskReference | null
    }

export interface FocusRound {
  id: string
  completedAt: number
  localDay: string
  task: TaskReference | null
}

export interface PhaseResult {
  phase: Phase
  completedAt: number
}

export interface Point {
  x: number
  y: number
}

export interface StoredState {
  version: 1
  tasks: Task[]
  durations: Durations
  stage: Stage
  selectedTaskId: string | null
  rounds: FocusRound[]
  lastResult: PhaseResult | null
  floatingPosition: Point | null
}

export function initialState(): StoredState {
  return {
    version: 1,
    tasks: [],
    durations: { ...defaultDurations },
    stage: { phase: 'focus', status: 'ready' },
    selectedTaskId: null,
    rounds: [],
    lastResult: null,
    floatingPosition: null
  }
}

export type TimerOperation = 'start' | 'pause' | 'resume' | 'reset'

export type ModelCommand =
  | { type: 'add-task'; title: string }
  | { type: 'edit-task'; id: string; title: string }
  | { type: 'complete-task'; id: string; completed: boolean }
  | { type: 'delete-task'; id: string }
  | { type: 'undo-delete'; id: string }
  | { type: 'set-durations'; durations: Durations }
  | { type: 'select-phase'; phase: Phase; revision: number }
  | { type: 'link-task'; taskId: string | null; revision: number }
  | { type: 'control-timer'; operation: TimerOperation; revision: number }
  | { type: 'retry-storage' }

export type Command =
  | ModelCommand
  | { type: 'show-float'; visible: boolean }
  | { type: 'check-update' }
  | { type: 'install-update' }

export type ActionResult =
  | { ok: true }
  | { ok: false; message: string; code?: 'storage' | 'stale' }

export interface TimerView {
  phase: Phase
  status: Stage['status']
  revision: number
  totalSeconds: number
  remainingSeconds: number
  task: (TaskReference & { deleted: boolean }) | null
  lastResult: PhaseResult | null
  interrupted: boolean
}

export interface ModelView {
  tasks: Task[]
  durations: Durations
  timer: TimerView
  todayRounds: number
  undoDeletions: TaskReference[]
  storageProblem: 'read' | 'write' | null
  pendingSave: boolean
}

export type UpdateState =
  | { status: 'unavailable' | 'idle' | 'checking' | 'current' }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'ready'; version: string; installFailed?: true }
  | { status: 'installing'; version: string }
  | { status: 'failed'; message: string }

export interface UpdateView {
  currentVersion: string
  state: UpdateState
}

export interface AppSnapshot extends ModelView {
  sequence: number
  floatVisible: boolean
  theme: 'light' | 'dark'
  update: UpdateView
}

export interface DeskGridBridge {
  snapshot: () => Promise<AppSnapshot>
  execute: (command: Command) => Promise<ActionResult>
  subscribe: (listener: (snapshot: AppSnapshot) => void) => () => void
}

export const channels = {
  snapshot: 'deskgrid:snapshot',
  execute: 'deskgrid:execute',
  changed: 'deskgrid:changed'
} as const

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isPhase(value: unknown): value is Phase {
  return phases.some((phase) => phase === value)
}

export function isDuration(phase: Phase, value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) &&
    value >= 1 && value <= durationLimits[phase]
}

export function isDurations(value: unknown): value is Durations {
  return isRecord(value) && phases.every((phase) => isDuration(phase, value[phase]))
}

export function isCommand(value: unknown): value is Command {
  if (!isRecord(value)) return false
  const hasRevision = typeof value.revision === 'number' && Number.isSafeInteger(value.revision)

  switch (value.type) {
    case 'add-task': return typeof value.title === 'string'
    case 'edit-task': return typeof value.id === 'string' && typeof value.title === 'string'
    case 'complete-task': return typeof value.id === 'string' && typeof value.completed === 'boolean'
    case 'delete-task':
    case 'undo-delete': return typeof value.id === 'string'
    case 'set-durations': return isDurations(value.durations)
    case 'select-phase': return hasRevision && isPhase(value.phase)
    case 'link-task': return hasRevision && (value.taskId === null || typeof value.taskId === 'string')
    case 'control-timer':
      return hasRevision && ['start', 'pause', 'resume', 'reset'].some((item) => item === value.operation)
    case 'retry-storage': return true
    case 'show-float': return typeof value.visible === 'boolean'
    case 'check-update':
    case 'install-update': return true
    default: return false
  }
}

export function localDay(timestamp: number): string {
  const date = new Date(timestamp)
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-')
}

export function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  return String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
}
