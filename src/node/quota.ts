import { lstat, open, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type Quota = {
  plan: string | null
  capturedAt: string
  windows: {
    name: string
    usedPercent: number
    windowMinutes: number | null
    resetsAt: string | null
  }[]
  credits?: string
}

function windowName(minutes: number | null, fallback: string) {
  if (!minutes) return fallback
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`
  if (minutes % 60 === 0) return `${minutes / 60} 小时`
  return `${minutes} 分钟`
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Only accept the account-wide bucket. A model-specific limit can use the same
// payload shape, but has a different reset time and a different allowance.
function snapshot(event: unknown): Quota | null {
  if (!record(event) || event.type !== 'event_msg' || typeof event.timestamp !== 'string') return null
  const payload = event.payload
  if (!record(payload) || payload.type !== 'token_count') return null
  const limits = payload.rate_limits
  if (!record(limits) || (limits.limit_id != null && limits.limit_id !== 'codex')) return null
  const time = Date.parse(event.timestamp)
  if (!Number.isFinite(time)) return null

  const plan = limits.plan_type
  const quota: Quota = {
    plan: typeof plan === 'string' && /^[a-zA-Z0-9_. -]{1,64}$/.test(plan) ? plan.trim() || null : null,
    capturedAt: new Date(time).toISOString(),
    windows: [],
  }
  for (const field of ['primary', 'secondary']) {
    const rate = limits[field]
    if (!record(rate)) continue
    const used = rate.used_percent
    if (typeof used !== 'number' || !Number.isFinite(used) || used < 0 || used > 100) continue
    const minutes = rate.window_minutes
    const windowMinutes =
      typeof minutes === 'number' && Number.isSafeInteger(minutes) && minutes > 0 ? minutes : null
    const reset = rate.resets_at
    const resetsAt =
      typeof reset === 'number' && reset > 0 && reset <= 8640000000000
        ? new Date(reset * 1000).toISOString()
        : null
    quota.windows.push({
      name: windowName(windowMinutes, field === 'primary' ? '主要额度' : '次要额度'),
      usedPercent: used,
      windowMinutes,
      resetsAt,
    })
  }

  const credits = limits.credits
  if (record(credits)) {
    if (credits.unlimited === true) quota.credits = '不限'
    else if (credits.has_credits === true) {
      const balance = credits.balance
      if (
        (typeof balance === 'string' || typeof balance === 'number') &&
        /^\d{1,24}(\.\d{1,16})?$/.test(String(balance))
      )
        quota.credits = String(balance)
    }
  }
  return quota.windows.length > 0 || quota.credits !== undefined ? quota : null
}

type Candidate = { path: string; modified: number }

// A resumed session may be stored in an old date directory. Use modification
// times for the shortlist and timestamps from the events to select the winner.
async function collect(folder: string, recent: Candidate[], depth = 0): Promise<void> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
  const files: string[] = []
  for (const entry of entries) {
    if (entry.isDirectory() && depth < 3 && /^\d{2,4}$/.test(entry.name)) {
      await collect(join(folder, entry.name), recent, depth + 1)
    } else if (entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name)) {
      files.push(join(folder, entry.name))
    }
  }
  for (let offset = 0; offset < files.length; offset += 32) {
    await Promise.all(
      files.slice(offset, offset + 32).map(async (path) => {
        const info = await lstat(path).catch(() => null)
        if (info?.isFile() && info.size > 0) recent.push({ path, modified: info.mtimeMs })
      }),
    )
  }
}

async function readTail(path: string): Promise<Quota | null> {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    // Large tool outputs can follow the latest quota. Keep I/O bounded even
    // for a rollout that has grown to hundreds of megabytes.
    for (const maxBytes of [64 * 1024, 1024 * 1024]) {
      const length = Math.min(maxBytes, size)
      const bytes = Buffer.alloc(length)
      const { bytesRead } = await file.read(bytes, 0, length, size - length)
      const lines = bytes.toString('utf8', 0, bytesRead).split('\n')
      for (let i = lines.length - 1; i >= (size > length ? 1 : 0); i--) {
        const line = lines[i]
        if (!line?.includes('"rate_limits"')) continue
        try {
          const result = snapshot(JSON.parse(line))
          if (result) return result
        } catch {
          // The CLI may still be appending this line.
        }
      }
      if (length === size) break
    }
    return null
  } finally {
    await file.close()
  }
}

/** Local snapshot only. Never consults credentials, starts Codex, or calls a service. */
export async function readQuota(
  home = process.env.CODEX_HOME || join(homedir(), '.codex'),
): Promise<Quota | null> {
  const candidates: Candidate[] = []
  await collect(join(home, 'sessions'), candidates)
  candidates.sort((a, b) => b.modified - a.modified)
  let newest: Quota | null = null
  for (const candidate of candidates.slice(0, 16)) {
    const quota = await readTail(candidate.path).catch(() => null)
    if (quota && (!newest || quota.capturedAt > newest.capturedAt)) newest = quota
  }
  return newest
}
