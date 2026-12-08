import { expect, test } from 'claude-code/testing'
import { CHILD_QUESTIONS } from '../hooks/register'

const INTRO = { id: 'intro', text: 'You are Claude Code.', scope: 'shared' } as const
const RENDER = { model: 'claude', promptModel: 'claude', surfaces: ['desktop'], tools: [], outputStyle: null, traits: [] } as const

test('the system prompt gets the rule for questions of child sessions, last', async ($, on) => {
  on('prompt.compose', () => ({ sections: [INTRO] }))
  const { sections } = await $.prompt.compose(RENDER)
  expect(sections).toEqual([INTRO, CHILD_QUESTIONS])
  expect(CHILD_QUESTIONS.scope).toBe('session')
})

test('the rule is not added twice', async ($, on) => {
  on('prompt.compose', () => ({ sections: [INTRO, CHILD_QUESTIONS] }))
  const { sections } = await $.prompt.compose(RENDER)
  expect(sections).toEqual([INTRO, CHILD_QUESTIONS])
})
