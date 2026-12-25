import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readQuota } from '../src/node/quota'

const timestamp = '2026-11-10T15:30:00.000Z'
const primary = { used_percent: 23.5, window_minutes: 300, resets_at: 1800000000 }
const secondary = { used_percent: 0, window_minutes: 10080, resets_at: 1800400000 }

function event(limits: unknown, time = timestamp) {
  return JSON.stringify({
    timestamp: time,
    type: 'event_msg',
    payload: { type: 'token_count', rate_limits: limits },
  })
}

describe('offline Codex quota', () => {
  let home: string
  let folder: string
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'dayleaf-quota-'))
    folder = join(home, 'sessions', '2026', '11', '10')
    await mkdir(folder, { recursive: true })
  })
  afterEach(async () => {
    await rm(home, { recursive: true, force: true })
  })

  it('keeps session identity and unrelated fields out of the quota snapshot', async () => {
    const sample = event({
      account_id: 'demo-user',
      email: 'demo@example.invalid',
      login_state: 'example',
      primary: { used_percent: 12, private_note: 'test data' },
      credits: { has_credits: true, balance: '3', owner: 'demo-user' },
    })
    await writeFile(join(folder, 'rollout-privacy.jsonl'), sample)
    expect(await readQuota(home)).toEqual({
      plan: null,
      capturedAt: timestamp,
      windows: [{ name: '主要额度', usedPercent: 12, windowMinutes: null, resetsAt: null }],
      credits: '3',
    })
  })

  it('returns only the reported windows and plan, including zero usage', async () => {
    await writeFile(
      join(folder, 'rollout-a.jsonl'),
      event({
        limit_id: 'codex',
        plan_type: 'plus',
        primary,
        secondary,
        credits: { has_credits: false, balance: '0' },
      }),
    )
    expect(await readQuota(home)).toEqual({
      plan: 'plus',
      capturedAt: timestamp,
      windows: [
        {
          name: '5 小时',
          usedPercent: 23.5,
          windowMinutes: 300,
          resetsAt: new Date(1800000000000).toISOString(),
        },
        {
          name: '7 天',
          usedPercent: 0,
          windowMinutes: 10080,
          resetsAt: new Date(1800400000000).toISOString(),
        },
      ],
    })
  })

  it('never guesses a missing plan, time period or reset time', async () => {
    await writeFile(
      join(folder, 'rollout-b.jsonl'),
      [
        event({ plan_type: 'pro', primary, secondary }),
        event({ primary: { used_percent: 42 }, secondary: null }, '2026-11-11T00:00:00Z'),
      ].join('\r\n'),
    )
    expect(await readQuota(home)).toEqual({
      plan: null,
      capturedAt: '2026-11-11T00:00:00.000Z',
      windows: [{ name: '主要额度', usedPercent: 42, windowMinutes: null, resetsAt: null }],
    })
  })

  it('ignores incomplete rows and other buckets, even after a long tool result', async () => {
    await writeFile(
      join(folder, 'rollout-c.jsonl'),
      [
        event({ primary, credits: { has_credits: true, balance: '15.20' } }),
        JSON.stringify({ type: 'response_item', payload: 'x'.repeat(180_000) }),
        event({ limit_id: 'another-model', secondary }),
        event({ primary: { used_percent: 'invalid' } }),
        event(null),
        '{"rate_limits":',
      ].join('\n'),
    )
    const info = await readQuota(home)
    expect(info?.credits).toBe('15.20')
    expect(info?.windows).toHaveLength(1)
    expect(info?.windows[0]?.usedPercent).toBe(23.5)
  })

  it('uses event timestamps when a resumed session is in an older directory', async () => {
    const olderDirectory = join(home, 'sessions', '2025', '02', '02')
    await mkdir(olderDirectory, { recursive: true })
    const resumed = join(olderDirectory, 'rollout-old.jsonl')
    await writeFile(resumed, event({ credits: { unlimited: true } }, '2026-11-11T02:00:00+00:00'))
    await utimes(resumed, 100, 100)
    await writeFile(join(folder, 'rollout-new.jsonl'), event({ primary }))
    expect(await readQuota(home)).toEqual({
      plan: null,
      capturedAt: '2026-11-11T02:00:00.000Z',
      windows: [],
      credits: '不限',
    })
  })

  it('returns null for a missing or unrelated cache', async () => {
    expect(await readQuota(join(home, 'missing'))).toBeNull()
    await writeFile(join(home, 'history.jsonl'), event({ primary }))
    await writeFile(join(folder, 'other.jsonl'), event({ primary }))
    await writeFile(
      join(folder, 'rollout-empty.jsonl'),
      [
        event({ primary }, 'bad-date'),
        event({ plan_type: 'plus', credits: { has_credits: false } }),
        event({ primary: { used_percent: -20 } }),
        JSON.stringify({ type: 'user_message', payload: { rate_limits: { primary } } }),
      ].join('\n'),
    )
    expect(await readQuota(home)).toBeNull()
  })
})
