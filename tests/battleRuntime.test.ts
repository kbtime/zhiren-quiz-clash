import { afterEach, expect, test, vi } from 'vitest'
import { config, match } from './fixtures'

afterEach(() => vi.unstubAllGlobals())

test('connect, duplicate connect, and reconnect have one owned frame and one visibility listener', () => {
  const callbacks = new Map<number, FrameRequestCallback>()
  let serial = 0
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    callbacks.set(++serial, cb)
    return serial
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id))
  const doc = Object.assign(new EventTarget(), { hidden: false })
  const add = vi.spyOn(doc, 'addEventListener')
  const remove = vi.spyOn(doc, 'removeEventListener')
  vi.stubGlobal('document', doc)
  const { runtime } = match(config())
  const disconnect = runtime.connect()
  const releaseDuplicate = runtime.connect()
  expect(callbacks.size).toBe(1)
  expect(add).toHaveBeenCalledTimes(1)
  releaseDuplicate()
  expect(callbacks.size).toBe(1)
  const draw = vi.fn()
  const unsubscribe = runtime.subscribeFrame(draw)
  const [id, frame] = [...callbacks][0]!
  callbacks.delete(id)
  frame(10)
  expect(draw).toHaveBeenCalledTimes(1)
  expect(callbacks.size).toBe(1)
  unsubscribe()
  disconnect()
  expect(remove).toHaveBeenCalledTimes(1)
  expect(callbacks.size).toBe(0)
  const reconnect = runtime.connect()
  expect(callbacks.size).toBe(1)
  reconnect()
  expect(callbacks.size).toBe(0)
})

test('BattleRuntime emits snapshot updates during ult countdown and immediately at urgent threshold', () => {
  const game = match(config())
  game.step(2850)
  for (let i = 0; i < 4; i++) {
    game.answer('P1', true)
    game.step(i === 3 ? 10 : 160)
  }
  expect(game.runtime.getSnapshot().fighters.P1.ultWindowRemainingMs).toBe(5000)

  let notifications = 0
  const unsub = game.runtime.subscribe(() => { notifications++ })
  // Step 500ms -> should emit timed UI snapshots (~10 times at 50ms cadence)
  game.step(500)
  expect(notifications).toBeGreaterThanOrEqual(8)
  expect(game.state().fighters.P1.ultWindowRemainingMs).toBe(4500)
  expect(game.runtime.getSnapshot().fighters.P1.ultWindowRemainingMs).toBeLessThanOrEqual(4550)

  // Advance to 1510ms left, then 10ms across 1500ms urgent boundary -> snapshot updates immediately on that exact tick
  game.step(2990)
  const beforeUrgent = notifications
  game.step(10)
  expect(notifications).toBeGreaterThan(beforeUrgent)
  expect(game.runtime.getSnapshot().fighters.P1.ultWindowRemainingMs).toBe(1500)
  unsub()
})
