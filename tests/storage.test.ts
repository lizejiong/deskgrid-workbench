import { mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { JsonStorage } from '../src/main/storage'
import { initialState } from '../src/shared/model'

test('reads and replaces the versioned state, preserving an unreadable file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'deskgrid-storage-'))
  const file = join(directory, 'workbench.json')
  try {
    const storage = new JsonStorage(file)
    expect(storage.read()).toEqual(initialState())
    const changed = {
      ...initialState(),
      floatingPosition: { x: -250, y: 20 },
      tasks: [{ id: 'task', title: '本机保存', createdAt: 5, completedAt: null }]
    }
    storage.write(changed)
    expect(storage.read()).toEqual(changed)
    storage.write({ ...changed, floatingPosition: null })
    expect(storage.read().floatingPosition).toBeNull()
    expect(readdirSync(directory)).toEqual(['workbench.json'])
    writeFileSync(file, '{"version":42}', 'utf8')
    expect(() => storage.read()).toThrow()
    expect(readFileSync(file, 'utf8')).toBe('{"version":42}')
  } finally {
    for (const entry of readdirSync(directory)) unlinkSync(join(directory, entry))
    rmdirSync(directory)
  }
})
