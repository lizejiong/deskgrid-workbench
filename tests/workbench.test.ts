import { describe, expect, test } from 'vitest'
import { initialState, localDay, type Phase, type StoredState, type TimerOperation } from '../src/shared/model'
import { Workbench, type Clock } from '../src/main/workbench'

function setup(wall = new Date(2026, 10, 29, 13).getTime(), initial = initialState()) {
  let monotonic = 0
  let written = structuredClone(initial)
  let allowWrite = true
  let allowRead = true
  const clock: Clock = { wall: () => wall, monotonic: () => monotonic }
  const ended: Array<[Phase, Phase]> = []
  const storage = {
    read: () => {
      if (!allowRead) throw new Error('read failed')
      return structuredClone(written)
    },
    write: (next: StoredState) => {
      if (!allowWrite) throw new Error('write failed')
      written = structuredClone(next)
    }
  }
  const load = () => new Workbench(storage, (phase, next) => ended.push([phase, next]), clock)
  return {
    workbench: load(),
    load,
    ended,
    disk: () => written,
    advance: (ms: number) => { monotonic += ms; wall += ms },
    jumpWall: (ms: number) => { wall += ms },
    allowWrites: (allowed: boolean) => { allowWrite = allowed },
    allowReads: (allowed: boolean) => { allowRead = allowed }
  }
}

function control(workbench: Workbench, operation: TimerOperation) {
  return workbench.execute({ type: 'control-timer', operation, revision: workbench.view().timer.revision })
}

function choose(workbench: Workbench, phase: Phase) {
  return workbench.execute({ type: 'select-phase', phase, revision: workbench.view().timer.revision })
}

describe('the shared Pomodoro timer', () => {
  test('rejects stale controls and uses elapsed time across wall-clock changes', () => {
    const harness = setup()
    const app = harness.workbench
    const revision = app.view().timer.revision
    expect(control(app, 'start').ok).toBe(true)
    expect(app.execute({ type: 'control-timer', operation: 'start', revision }))
      .toMatchObject({ ok: false, code: 'stale' })
    harness.advance(4800)
    harness.jumpWall(60 * 60_000)
    app.tick()
    expect(app.view().timer.remainingSeconds).toBe(1496)
    control(app, 'pause')
    harness.advance(40_000)
    expect(app.view().timer).toMatchObject({ status: 'paused', remainingSeconds: 1496 })
    app.execute({ type: 'set-durations', durations: { focus: 1, shortBreak: 2, longBreak: 3 } })
    control(app, 'resume')
    expect(app.view().timer.totalSeconds).toBe(1500)
    control(app, 'reset')
    expect(app.view().timer).toMatchObject({ status: 'ready', remainingSeconds: 60 })
    expect(app.view().todayRounds).toBe(0)
  })

  test('prepares breaks by completed rounds, emits each completion once and waits for the next start', () => {
    const harness = setup()
    const app = harness.workbench
    app.execute({ type: 'set-durations', durations: { focus: 1, shortBreak: 1, longBreak: 1 } })
    for (let round = 1; round <= 4; round += 1) {
      choose(app, 'focus')
      control(app, 'start')
      harness.advance(60_000)
      app.tick()
      app.tick()
      expect(app.view().timer).toMatchObject({
        phase: round === 4 ? 'longBreak' : 'shortBreak', status: 'ready'
      })
      expect(app.view().todayRounds).toBe(round)
      expect(harness.ended).toHaveLength(round)
    }
    control(app, 'start')
    harness.advance(61_000)
    app.tick()
    expect(app.view().timer).toMatchObject({ phase: 'focus', status: 'ready' })
    expect(harness.disk().rounds).toHaveLength(4)
    expect(harness.ended.at(-1)).toEqual(['longBreak', 'focus'])
  })

  test('uses the natural completion date, including when processing happens after midnight', () => {
    const start = new Date(2026, 10, 29, 23, 58, 59, 800).getTime()
    const harness = setup(start)
    const app = harness.workbench
    app.execute({ type: 'set-durations', durations: { focus: 1, shortBreak: 1, longBreak: 1 } })
    control(app, 'start')
    harness.advance(60_400)
    app.tick()
    expect(harness.disk().rounds[0]).toMatchObject({ completedAt: start + 60_000, localDay: localDay(start) })
    expect(app.view().todayRounds).toBe(0)
    choose(app, 'focus')
    control(app, 'start')
    harness.advance(60_000)
    app.tick()
    expect(harness.disk().rounds[1].localDay).toBe(localDay(start + 120_400))
    expect(app.view().todayRounds).toBe(1)
  })

  test('freezes for sleep, restores graceful exits and reports interrupted running sessions', () => {
    const harness = setup()
    const app = harness.workbench
    control(app, 'start')
    harness.advance(16_000)
    app.pauseForSleep()
    harness.advance(7_200_000)
    app.tick()
    expect(app.view().timer).toMatchObject({ status: 'paused', remainingSeconds: 1484 })
    control(app, 'resume')
    harness.advance(10_000)
    expect(app.prepareQuit()).toBe(true)
    const reopened = harness.load()
    expect(reopened.view().timer).toMatchObject({ status: 'paused', remainingSeconds: 1474 })
    control(reopened, 'resume')
    const interrupted = harness.load()
    expect(interrupted.view().timer).toMatchObject({ phase: 'focus', status: 'ready', interrupted: true })
    expect(interrupted.view().todayRounds).toBe(0)
  })

  test('settles an overdue round before suspending', () => {
    const harness = setup()
    const app = harness.workbench
    control(app, 'start')
    harness.advance(25 * 60_000)
    app.pauseForSleep()
    expect(app.view().timer).toMatchObject({ phase: 'shortBreak', status: 'ready' })
    expect(app.view().todayRounds).toBe(1)
  })

  test('shows failed settlement immediately and records only one round on retry', () => {
    const harness = setup()
    const app = harness.workbench
    control(app, 'start')
    harness.allowWrites(false)
    harness.advance(25 * 60_000)
    app.tick()
    expect(app.view()).toMatchObject({
      todayRounds: 0, storageProblem: 'write', pendingSave: true,
      timer: { status: 'ready', phase: 'shortBreak', lastResult: { phase: 'focus' } }
    })
    expect(app.execute({ type: 'retry-storage' }).ok).toBe(false)
    harness.allowWrites(true)
    app.execute({ type: 'retry-storage' })
    app.execute({ type: 'retry-storage' })
    expect(app.view()).toMatchObject({ todayRounds: 1, storageProblem: null, pendingSave: false })
    expect(harness.disk().rounds).toHaveLength(1)
    expect(harness.ended).toEqual([['focus', 'shortBreak']])
  })
})

describe('tasks and local data', () => {
  test('retains the round title while editing, completing, deleting and restoring its task', () => {
    const harness = setup()
    const app = harness.workbench
    app.execute({ type: 'add-task', title: '  草稿  ' })
    const [task] = app.view().tasks
    app.execute({ type: 'link-task', taskId: task.id, revision: app.view().timer.revision })
    control(app, 'start')
    app.execute({ type: 'edit-task', id: task.id, title: '最终稿' })
    app.execute({ type: 'complete-task', id: task.id, completed: true })
    app.execute({ type: 'delete-task', id: task.id })
    expect(app.view().timer.task).toMatchObject({ title: '草稿', deleted: true })
    app.execute({ type: 'undo-delete', id: task.id })
    expect(app.view().timer.task).toMatchObject({ title: '草稿', deleted: false })
    expect(app.view().tasks[0]).toMatchObject({ id: task.id, title: '最终稿', completedAt: expect.any(Number) })
    harness.advance(25 * 60_000)
    app.tick()
    choose(app, 'focus')
    expect(app.view().timer.task).toBeNull()
    expect(harness.disk().rounds[0].task).toEqual({ id: task.id, title: '草稿' })
  })

  test('gives each deletion its own deadline', () => {
    const harness = setup()
    const app = harness.workbench
    app.execute({ type: 'add-task', title: '第一项' })
    app.execute({ type: 'add-task', title: '第二项' })
    const [second, first] = app.view().tasks
    app.execute({ type: 'delete-task', id: first.id })
    harness.advance(6_000)
    app.execute({ type: 'delete-task', id: second.id })
    harness.advance(4_001)
    app.tick()
    expect(app.view().undoDeletions.map(({ id }) => id)).toEqual([second.id])
    expect(app.execute({ type: 'undo-delete', id: first.id }).ok).toBe(false)
    expect(app.execute({ type: 'undo-delete', id: second.id }).ok).toBe(true)
    expect(harness.load().view().tasks).toEqual([second])
  })

  test('protects unreadable data and failed changes until a successful retry', () => {
    const harness = setup()
    harness.workbench.execute({ type: 'add-task', title: '已保存' })
    harness.allowReads(false)
    const app = harness.load()
    expect(app.view().storageProblem).toBe('read')
    expect(app.execute({ type: 'add-task', title: '未读取时的输入' }).ok).toBe(false)
    harness.allowReads(true)
    app.execute({ type: 'retry-storage' })
    harness.allowWrites(false)
    const newTask = { type: 'add-task', title: '重试的输入' } as const
    expect(app.execute(newTask).ok).toBe(false)
    expect(app.view().tasks.map(({ title }) => title)).toEqual(['已保存'])
    harness.allowWrites(true)
    expect(app.execute(newTask).ok).toBe(true)
    expect(harness.load().view().tasks.map(({ title }) => title)).toEqual(['重试的输入', '已保存'])
  })
})
