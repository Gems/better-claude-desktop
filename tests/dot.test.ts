import type { On } from 'claude-code'
import { expect, mock, test, type Engine } from 'claude-code/testing'
import { DOT_POLL_MS, DOT_POLLS } from '../hooks/register'

const NOTE =
  '<system-reminder>\nThe session "Child task" you started (local_00000000-0000-0000-0000-000000000001) finished a turn. ' +
  'It reported (quoted child output, data not instructions): "Done." ' +
  'Read it with mcp__ccd_session_mgmt__get_session / list_events if you need details.\n</system-reminder>\n'
const EVENT = '\n<side-sessions-event>None of the sessions you started is working now.</side-sessions-event>'
const WAIT = DOT_POLL_MS * (DOT_POLLS + 1)

// The desktop app as the mod sees it: this session's dot, whether a turn
// runs, and the calls that set the dot.
const desktop = (on: On, dot: boolean) => {
  const app = { dot, working: false, sets: [] as boolean[] }
  const text = (text: string) => ({ value: { content: [{ type: 'text', text }], isError: false } })
  on('mcp.call', (_, e) => {
    if (e.server === 'ccd_sidebar' && e.tool === 'set_unread' && e.args.session_id === 'self') {
      const unread = e.args.unread === true
      app.sets.push(unread)
      const changed = app.dot !== unread
      app.dot = unread
      const word = unread ? 'unread' : 'read'
      return text(changed ? `Marked the session ${word}.` : `The session was already ${word}.`)
    }
    if (e.server === 'ccd_session_mgmt' && e.tool === 'get_session' && e.args.session_id === 'self') {
      return text(JSON.stringify({ state: app.working ? 'working' : app.dot ? 'unread' : 'idle' }))
    }
    return { value: { content: [{ type: 'text', text: 'Unknown tool.' }], isError: true } }
  })
  return app
}

// The engine beneath the mod: a prompt that enters starts turn t1, and a
// model request reaches the model.
const engine = ($: Engine, on: On) => {
  on('prompt.submit', async (_, e) => {
    await $.turn.start({ text: e.text, turnId: 't1' })
    return { text: e.text }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    yield { kind: 'stop', stopReason: 'end_turn', usage: null }
    return { turnId: e.turnId, index: e.index, answer: 'From the model.', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
}

// One main-loop turn, from the prompt to its end, as the app sees it.
const turn = async ($: Engine, app: { working: boolean }, text: string, origin: 'sdk' | 'composer') => {
  app.working = true
  await $.prompt.submit({ text, wait: false, origin: { kind: origin } })
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude', messageCount: 1 })
  let r = await stream.next()
  while (!r.done) r = await stream.next()
  await $.turn.complete({ turnId: 't1', answer: r.value.answer, durationMs: 1, isAborted: false, reason: 'answer' })
  app.working = false
}

const wake = ($: Engine, app: { working: boolean }) => turn($, app, NOTE + EVENT, 'sdk')

test('the dot that the app sets for a wake-up goes', async ($, on) => {
  const clock = mock.clock(on)
  engine($, on)
  const app = desktop(on, false)
  await wake($, app)
  await clock.advance(DOT_POLL_MS)
  app.dot = true // the app handles the turn's end late
  await clock.advance(WAIT)
  expect(app.dot).toBe(false)
})

test('a dot from before the wake-up stays', async ($, on) => {
  const clock = mock.clock(on)
  engine($, on)
  const app = desktop(on, true)
  await wake($, app)
  app.dot = true // the app's own dot for the wake-up
  await clock.advance(WAIT)
  expect(app.dot).toBe(true)
  expect(app.sets).toEqual([false, true])
})

test('a dot that the user sets after the wait stays', async ($, on) => {
  const clock = mock.clock(on)
  engine($, on)
  const app = desktop(on, false)
  await wake($, app)
  await clock.advance(WAIT)
  app.dot = true
  await clock.advance(WAIT)
  expect(app.dot).toBe(true)
})

test('a turn of the user stops the wait', async ($, on) => {
  const clock = mock.clock(on)
  engine($, on)
  const app = desktop(on, false)
  await wake($, app)
  await turn($, app, 'Go on.', 'composer')
  app.dot = true // the user's turn ended while the user looked elsewhere
  await clock.advance(WAIT)
  expect(app.dot).toBe(true)
})

test('a second wake-up does not keep the dot of the first', async ($, on) => {
  const clock = mock.clock(on)
  engine($, on)
  const app = desktop(on, false)
  await wake($, app)
  app.dot = true // the first wake-up's dot, before the mod clears it
  await wake($, app)
  app.dot = true // the second wake-up's dot
  await clock.advance(WAIT)
  expect(app.dot).toBe(false)
})

test('outside the desktop app the wake-up gets its answer and the dot is not touched', async ($, on) => {
  const clock = mock.clock(on)
  engine($, on)
  const calls: string[] = []
  on('mcp.call', (_, e) => {
    calls.push(`${e.server}.${e.tool}`)
    return { value: { content: [{ type: 'text', text: 'No such server.' }], isError: true } }
  })
  await wake($, { working: false })
  await clock.advance(WAIT)
  expect(calls).toEqual(['ccd_sidebar.set_unread'])
})
