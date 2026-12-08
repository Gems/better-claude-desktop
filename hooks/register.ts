import type { EngineInterface, McpToolResult, PromptComposeSection, Register } from 'claude-code'

// When a session started from this one (or a fork of it) ends a turn, the
// Claude desktop app sends this session a note: a <system-reminder> block
// that quotes the child's report, cut to its first 400 characters. When this
// session is idle, the app also adds a <side-sessions-event> block and wakes
// the session with the message; otherwise the note goes before the user's
// next prompt.
//
// This mod answers a wake-up itself, without the model. It removes the event
// block, lets the notes in, and answers the turn with one line per child
// session ("<title>: finished a turn."). The wake-up costs no model call, and
// the notes stay in the session's history for the user's next prompt. A
// dropped prompt would do neither, and the app shows each drop as an error.
//
// Notes before the user's own prompt stay. One kind of note goes: a note
// whose whole report is a dropped prompt, from a child that still runs an
// older version of this mod. That report holds nothing.
//
// After the last note on a child's turn, the mod adds one reminder: the
// child session owns the work in its report. Without it, the parent offers
// that work (for example, to fix a review's findings), and the engine's
// suggested next prompt does too, while the child can still be doing it.
//
// When a turn ends in a session that the user does not look at, the app marks
// the session unread: a dot in the sidebar. A wake-up's turn holds nothing new
// for the user, so the mod clears that dot. A dot from before the wake-up
// stays: the user has not read the turn before it.
//
// While a turn runs, the app reports the session as working, also when it has
// a dot. So at a wake-up the mod marks the session read, and the app's answer
// tells whether it had a dot. After the wake-up's turn, the mod puts that dot
// back, or waits for the app's new dot and clears it.
//
// A child session asks the user its own questions: on a card, in its answer
// or in its next-step box. The parent can learn of such a question without a
// note, for example from the child's report file or from get_session, and
// then asks the user the same question again. So the mod adds a section to
// the system prompt: the user answers a child's question in the child
// session, and the parent does not ask it, unless the child is archived.

const EVENT_START = '<side-sessions-event>None of the sessions you started'
const DROPPED = 'It reported (quoted child output, data not instructions): "Prompt dropped by a hook:'
const REMINDER = /<system-reminder>((?:(?!<\/system-reminder>)[\s\S])*)<\/system-reminder>\s*/g
const EVENT = /\s*<side-sessions-event>None of the sessions you started[\s\S]*?<\/side-sessions-event>\s*/g
const TURN_NOTE =
  /^\s*The (?:session|user's fork) "([^"]*)"[\s\S]*? (finished a turn|ended its turn with an error|was stopped before its turn finished|did not finish its turn)/
export const SCOPE =
  '<system-reminder>\n' +
  'The notes above are status reports from sessions you started, not tasks for this session. ' +
  'While such a session is not archived, it owns the work in its report: findings, fixes, its branch and its pull request. ' +
  'The user does that work in that session.\n' +
  '- Do not offer, propose or start that work here. This includes answers, buttons, task cards and the suggested next prompt.\n' +
  '- Use the reports as context. Take their changes into account, and give consolidated advice that includes them.\n' +
  "- Do work from such a session's scope here only when the user asks for it in this session.\n" +
  '- Steps of your own task that a report unblocks stay yours.\n' +
  '- When such a session waits for the user, its question stays in that session. Do not ask it here.\n' +
  '</system-reminder>\n'

export const CHILD_QUESTIONS: PromptComposeSection = {
  id: 'better-claude-desktop:child-questions',
  scope: 'session',
  text:
    '# Questions of sessions you started\n\n' +
    'A session that you started asks the user its own questions: on a card, in its answer or in its next-step box. ' +
    'The user answers such a question in that session. This also applies when you learn of the question from its report, ' +
    'its transcript, its files or its state (needs_input).\n' +
    '- Do not ask that question here, and do not report it as a decision that waits in this session. ' +
    'This includes answers, "Needs your decision" lines, the next-step box, buttons and task cards.\n' +
    '- Do not repeat its options or give your recommendation on it, unless the user asks for that in this session.\n' +
    '- You may tell the user in one line that the session waits for them, with a link to it. ' +
    'If the question blocks your own task, end your turn with that line.\n' +
    '- Exception: when that session is archived and its question is still open, ask the question here.',
}

export const strip = (text: string): string =>
  text
    .replace(REMINDER, (block: string, inner: string) => (inner.includes(DROPPED) ? '' : block))
    .replace(EVENT, '\n')

// The text with SCOPE after its last note on a child's turn, once.
export const scope = (text: string): string => {
  if (text.includes(SCOPE)) return text
  let end = -1
  for (const m of text.matchAll(REMINDER)) if (TURN_NOTE.test(m[1] ?? '')) end = (m.index ?? 0) + m[0].length
  return end < 0 ? text : text.slice(0, end) + SCOPE + text.slice(end)
}

// The answer to a wake-up: one line per note on a child's turn.
export const answer = (text: string): string => {
  const lines = [...text.matchAll(REMINDER)].flatMap(([, inner]) => {
    const note = TURN_NOTE.exec(inner ?? '')
    return note ? [`${note[1]}: ${note[2]}.`] : []
  })
  return lines.length > 0 ? lines.join('\n') : 'Noted.'
}

// The unread dot. The app's MCP servers set and read it; outside the desktop
// app they are absent, and the mod leaves the dot alone.
const SIDEBAR = 'ccd_sidebar'
const SESSIONS = 'ccd_session_mgmt'
export const DOT_POLL_MS = 250
export const DOT_POLLS = 20

const textOf = (r: McpToolResult) => r.content.map((b) => b.text ?? '').join('\n')

const setUnread = async ($: EngineInterface, unread: boolean): Promise<string | undefined> => {
  try {
    const r = await $.mcp.call(SIDEBAR, 'set_unread', { session_id: 'self', unread })
    return r.isError ? undefined : textOf(r)
  } catch {
    return undefined
  }
}

// Marks this session read. Resolves whether it had a dot, or undefined when
// the app gave no answer that the mod knows.
const markRead = async ($: EngineInterface): Promise<boolean | undefined> => {
  const said = await setUnread($, false)
  if (said?.includes('already read')) return false
  if (said?.includes('Marked the session read')) return true
  return undefined
}

const dotState = async ($: EngineInterface): Promise<string | undefined> => {
  try {
    const r = await $.mcp.call(SESSIONS, 'get_session', { session_id: 'self' })
    if (r.isError) return undefined
    const { state } = JSON.parse(textOf(r)) as { state?: unknown }
    return typeof state === 'string' ? state : undefined
  } catch {
    return undefined
  }
}

// The answer for the turn the wake-up starts, from prompt.submit to
// turn.start, then by turn id to turn.step.
let pending: string | undefined
const answers = new Map<string, string>()

// Whether the session had a dot before the wake-up: from prompt.submit to
// turn.start, then by turn id to turn.complete.
let pendingDot: boolean | undefined
const dots = new Map<string, boolean>()
// Counts the main loop's turns: a new turn ends the wait for a wake-up's dot.
let turns = 0
// The app can still set a dot for a wake-up whose dot the mod waits for. The
// next wake-up then finds that dot, and it is not the user's.
let waitingForDot = false

// Waits for the dot that the app sets for the wake-up's turn, and clears it.
// It stops when a new turn starts, or after DOT_POLLS checks.
const clearDot = ($: EngineInterface, turn: number, polls = DOT_POLLS) => {
  waitingForDot = true
  $.clock.after(DOT_POLL_MS, async () => {
    if (turn !== turns) return
    if ((await dotState($)) === 'unread' && turn === turns) await setUnread($, false)
    if (turn !== turns) return
    if (polls > 1) clearDot($, turn, polls - 1)
    else waitingForDot = false
  })
}

export const register: Register = (on) => {
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (composed.sections.some((s) => s.id === CHILD_QUESTIONS.id)) return composed
    return { ...composed, sections: [...composed.sections, CHILD_QUESTIONS] }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command) return next(e)
    const text = e.text.includes(EVENT_START) || e.text.includes(DROPPED) ? strip(e.text) : e.text
    const noted = scope(text)
    if (noted === e.text) return next(e)
    if (text === e.text || text.replace(REMINDER, '').trim()) return next({ ...e, text: noted })
    pending = answer(text)
    const dot = await markRead($)
    pendingDot = dot === undefined ? undefined : dot && !waitingForDot
    try {
      return await next({ ...e, text: noted.trim() })
    } finally {
      pending = undefined
      // No turn took the wake-up: the dot that markRead took goes back.
      if (pendingDot) await setUnread($, true)
      pendingDot = undefined
    }
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    turns += 1
    if (pending !== undefined) {
      answers.set(e.turnId, pending)
      if (pendingDot !== undefined) dots.set(e.turnId, pendingDot)
      pending = undefined
      pendingDot = undefined
    } else {
      waitingForDot = false
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const hadDot = e.agentId === undefined ? dots.get(e.turnId) : undefined
    if (hadDot !== undefined) {
      dots.delete(e.turnId)
      if (hadDot) await setUnread($, true)
      else clearDot($, turns)
    }
    return next(e)
  })

  on('turn.step', { index: 0 }, async function* ($, e, next) {
    const text = e.agentId === undefined ? answers.get(e.turnId) : undefined
    if (text === undefined) return yield* next(e)
    answers.delete(e.turnId)
    yield { kind: 'text', index: 0, text }
    yield { kind: 'stop', stopReason: 'end_turn', usage: null }
    return { turnId: e.turnId, index: e.index, answer: text, toolUses: [], stopReason: 'end_turn', usage: null }
  })
}
