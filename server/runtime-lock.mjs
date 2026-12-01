import { existsSync, readFileSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export function runtimeIsRunning(directory) {
  const file = join(directory, 'service.lock.json')
  if (!existsSync(file)) return false
  try {
    const row = JSON.parse(readFileSync(file, 'utf8'))
    if (!Number.isSafeInteger(row.pid) || row.pid < 1) return true
    try { process.kill(row.pid, 0); return true } catch (error) { return error.code !== 'ESRCH' }
  } catch { throw new Error('无法读取考试服务锁，请检查 data/runtime/service.lock.json。 / Cannot read exam service lock.') }
}

export function acquireRuntimeLock(directory) {
  if (runtimeIsRunning(directory)) throw new Error('考试服务已在运行，请勿重复启动。 / An exam service is already running for these records.')
  const file = join(directory, 'service.lock.json'), token = randomUUID()
  mkdirSync(directory, { recursive: true })
  if (existsSync(file)) unlinkSync(file)
  writeFileSync(file, JSON.stringify({ pid: process.pid, token, startedAt: new Date().toISOString() }), { flag: 'wx', mode: 0o600 })
  return () => {
    if (existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).token === token) unlinkSync(file)
  }
}
