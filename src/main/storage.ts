import { randomUUID } from 'node:crypto'
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname } from 'node:path'
import {
  initialState,
  isDurations,
  isPhase,
  isRecord,
  type StoredState
} from '../shared/model'

export interface StateStorage {
  read: () => StoredState
  write: (state: StoredState) => void
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 8.64e15
}

function hasTaskIdentity(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.title === 'string' && value.title.trim().length > 0
}

function isStoredStage(value: unknown): boolean {
  if (!isRecord(value) || !isPhase(value.phase)) return false
  if (value.status === 'ready') return true
  return (value.status === 'running' || value.status === 'paused') &&
    typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.durationMs === 'number' && Number.isSafeInteger(value.durationMs) && value.durationMs > 0 &&
    typeof value.remainingMs === 'number' && Number.isFinite(value.remainingMs) &&
    value.remainingMs > 0 && value.remainingMs <= value.durationMs &&
    (value.task === null || hasTaskIdentity(value.task))
}

function isStoredState(value: unknown): value is StoredState {
  return isRecord(value) && value.version === 1 &&
    isDurations(value.durations) && isStoredStage(value.stage) &&
    (value.selectedTaskId === null || typeof value.selectedTaskId === 'string') &&
    (value.lastResult === null || (
      isRecord(value.lastResult) && isPhase(value.lastResult.phase) &&
      isTimestamp(value.lastResult.completedAt)
    )) &&
    (value.floatingPosition === null || (
      isRecord(value.floatingPosition) && Number.isSafeInteger(value.floatingPosition.x) &&
      Number.isSafeInteger(value.floatingPosition.y)
    )) &&
    Array.isArray(value.tasks) && value.tasks.every((task: unknown) =>
      hasTaskIdentity(task) && isTimestamp(task.createdAt) &&
      (task.completedAt === null || isTimestamp(task.completedAt))
    ) &&
    Array.isArray(value.rounds) && value.rounds.every((round: unknown) =>
      isRecord(round) && typeof round.id === 'string' && round.id.length > 0 &&
      isTimestamp(round.completedAt) && typeof round.localDay === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(round.localDay) && (round.task === null || hasTaskIdentity(round.task))
    )
}

export class JsonStorage implements StateStorage {
  constructor(private readonly filename: string) {}

  read(): StoredState {
    let text: string
    try {
      text = readFileSync(this.filename, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return initialState()
      throw error
    }

    const decoded: unknown = JSON.parse(text)
    if (!isStoredState(decoded)) throw new Error('Invalid DeskGrid data file')
    return decoded
  }

  write(state: StoredState): void {
    mkdirSync(dirname(this.filename), { recursive: true })
    const temporary = this.filename + '.' + randomUUID() + '.tmp'
    try {
      const descriptor = openSync(temporary, 'wx')
      try {
        writeFileSync(descriptor, JSON.stringify(state, null, 2) + '\n', 'utf8')
        fsyncSync(descriptor)
      } finally {
        closeSync(descriptor)
      }
      renameSync(temporary, this.filename)
    } catch (error) {
      try {
        rmSync(temporary, { force: true })
      } catch {
        // Cleanup is best effort. The previous data file is still safe.
      }
      throw error
    }
  }
}
