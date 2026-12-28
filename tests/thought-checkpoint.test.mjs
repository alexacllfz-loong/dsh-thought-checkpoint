import assert from 'node:assert/strict'
import test from 'node:test'

import { apply } from '../index.js'

function makeArgs(overrides = {}) {
  return {
    question: '这份研判的主线，应该先强调哪一种判断？',
    context: '共同前提：两条路都建立在现有材料和已核实数据上。争议在于，是强调趋势已经转折，还是强调约束条件尚未解除。',
    options: [
      {
        label: '强调趋势转折',
        evidence: '最近两个季度的核心指标出现同向变化，且已排除统计口径变化。',
        cost: '会弱化尚未解除的制度约束，读者可能高估变化的不可逆性。',
      },
      {
        label: '强调约束仍在',
        evidence: '关键授权、配套规则和资金期限都尚未完成，当前变化仍有回摆可能。',
        cost: '结论会偏保守，可能错过正在形成的政策转向。',
      },
    ],
    ...overrides,
  }
}

function makeHarness(response) {
  let section
  let tool
  const requests = []
  const state = { turn: 1 }
  const ctx = {
    systemPrompt: {
      section(value) {
        section = value
        return () => {}
      },
    },
    tools: {
      register(definition) {
        tool = definition
        return () => {}
      },
    },
    userQuestions: {
      async ask(request) {
        requests.push(request)
        if (response instanceof Error) throw response
        if (typeof response === 'function') return response(request)
        return response
      },
    },
    agents: {
      turnBoundaryOf() {
        return { lastTurn: state.turn }
      },
    },
  }

  apply(ctx)
  const controller = new AbortController()
  const agent = { id: 'agent-1', session: { id: 'session-1' } }
  const exec = { callId: 'call-1', agent, signal: controller.signal }

  return {
    section,
    tool,
    requests,
    exec,
    controller,
    state,
    call: (args = makeArgs()) => tool.execute(args, exec),
  }
}

const answered = {
  answers: [
    {
      id: 'direction',
      selected: ['强调约束仍在'],
    },
  ],
}

test('registers the prompt section and one model-facing tool', () => {
  const h = makeHarness(answered)

  assert.ok(h.section)
  assert.equal(h.section.name, 'thought-checkpoint')
  assert.equal(h.section.order, 4100)
  assert.match(h.section.text, /thought_checkpoint/)
  assert.match(h.section.text, /先不要替用户收束/)
  assert.match(h.section.text, /不要给任何选项标“推荐”/)
  assert.match(h.section.text, /跳过或关闭/)
  assert.match(h.section.text, /同一轮最多校准一次/)
  assert.match(h.section.text, /本轮不得再次弹窗重问这个分歧/)

  assert.ok(h.tool)
  assert.equal(h.tool.name, 'thought_checkpoint')
  assert.equal(h.tool.host, 'independent')
  assert.equal(h.tool.parameters.properties.options.minItems, 2)
  assert.equal(h.tool.parameters.properties.options.maxItems, 4)
  assert.equal(typeof h.tool.execute, 'function')
  assert.equal(typeof h.tool.output.render, 'function')
})

test('turns the fork into the native question payload without a recommendation', async () => {
  const h = makeHarness(answered)
  const result = await h.call()

  assert.equal(h.requests.length, 1)
  const request = h.requests[0]
  assert.equal(request.agent, h.exec.agent)
  assert.equal(request.signal, h.exec.signal)
  assert.equal(request.wait, undefined)
  assert.equal(request.timeout, undefined)

  assert.equal(request.questions.length, 1)
  const question = request.questions[0]
  assert.equal(question.id, 'direction')
  assert.equal(question.header, '思路校准')
  assert.equal(question.question, makeArgs().question)
  assert.match(question.detail, /判断前的分歧点，不是执行确认/)
  assert.match(question.detail, /共同前提：/)
  assert.match(question.detail, /核心争点|争议在于/)
  assert.match(question.detail, /\*\*方向 1 · 强调趋势转折\*\*/)
  assert.match(question.detail, /依据：最近两个季度/)
  assert.match(question.detail, /代价或风险：会弱化/)
  assert.match(question.detail, /\*\*方向 2 · 强调约束仍在\*\*/)
  assert.equal(question.options.length, 2)
  assert.deepEqual(
    question.options.map(option => option.label),
    ['强调趋势转折', '强调约束仍在'],
  )
  assert.ok(question.options.every(option => option.description === undefined))
  assert.ok(!question.options.some(option => /recommended/i.test(option.label)))

  assert.deepEqual(result, {
    answers: [
      {
        id: 'direction',
        selected: ['强调约束仍在'],
      },
    ],
  })
  assert.deepEqual(JSON.parse(h.tool.output.render({}, result)[0].text), result)
})

test('passes a plain free-text answer through without inventing a selected option', async () => {
  const h = makeHarness({
    answers: [{ id: 'direction', selected: [], custom: '两条都不对，请先把评价标准改成长期可行性。' }],
  })
  const result = await h.call()
  assert.deepEqual(result, {
    answers: [
      {
        id: 'direction',
        selected: [],
        custom: '两条都不对，请先把评价标准改成长期可行性。',
      },
    ],
  })
})

test('allows one checkpoint per turn, then resumes on the next turn', async () => {
  const h = makeHarness(answered)
  await h.call()
  assert.equal(h.requests.length, 1)

  const repeated = await h.call()
  assert.deepEqual(repeated.answers, [{ id: 'direction', selected: [] }])
  assert.match(repeated.note, /本轮已经进行过一次思路校准/)
  assert.equal(h.requests.length, 1)

  h.state.turn = 2
  await h.call()
  assert.equal(h.requests.length, 2)
})

test('treats skip as no choice and tells the model so explicitly', async () => {
  for (const response of [
    { answers: [{ id: 'direction', selected: [] }] },
    { answers: [{ id: 'direction', selected: [], custom: '   ' }] },
  ]) {
    const h = makeHarness(response)
    const result = await h.call()
    assert.deepEqual(result.answers, [{ id: 'direction', selected: [] }])
    assert.match(result.note, /跳过/)
    assert.match(result.note, /不要把跳过当成对任何方向的选择/)
  }
})

test('rejects missing, too few, too many, duplicate or empty option fields', async () => {
  const cases = [
    [{ question: '' }, /question 必须是非空字符串/],
    [{ context: '   ' }, /context 必须是非空字符串/],
    [{ options: [] }, /2–4 个真实可走的方向/],
    [{ options: [makeArgs().options[0]] }, /2–4 个真实可走的方向/],
    [{ options: Array.from({ length: 5 }, (_, i) => ({ ...makeArgs().options[0], label: `方向${i}` })) }, /2–4 个真实可走的方向/],
    [{ options: [makeArgs().options[0], { ...makeArgs().options[1], evidence: ' ' }] }, /evidence 必须是非空字符串/],
    [{ options: [makeArgs().options[0], { ...makeArgs().options[1], cost: '' }] }, /cost 必须是非空字符串/],
    [{ options: [makeArgs().options[0], { ...makeArgs().options[1], label: makeArgs().options[0].label }] }, /label 必须互不相同/],
    [{ options: [makeArgs().options[0], { ...makeArgs().options[1], label: '方案 B（推荐）' }] }, /不要在 options\.label 上加“推荐”标记/],
    [{ options: [makeArgs().options[0], { ...makeArgs().options[1], label: 'Option B (Recommended)' }] }, /不要在 options\.label 上加“推荐”标记/],
  ]

  for (const [override, pattern] of cases) {
    const h = makeHarness(answered)
    await assert.rejects(() => h.call(makeArgs(override)), pattern)
    assert.equal(h.requests.length, 0)
  }
})

test('asks the model to compress absurdly long payloads instead of sending them', async () => {
  const h = makeHarness(answered)
  await assert.rejects(() => h.call(makeArgs({ context: '字'.repeat(2501) })), /context 超过 2500 字符/)
  assert.equal(h.requests.length, 0)
})

test('turns close, subagent and no-provider failures into an explicit no-choice result', async () => {
  const cases = [
    ['ASK_CANCELLED', /用户关闭了弹窗/],
    ['DELEGATED_CALLER', /子代理/],
    ['NO_PROVIDER', /没有可用的用户问答界面/],
    ['CALLER_NOT_LIVE', /没有可用的用户问答界面/],
  ]

  for (const [code, pattern] of cases) {
    const error = Object.assign(new Error(code), { code })
    const h = makeHarness(error)
    const result = await h.call()
    assert.deepEqual(result.answers, [{ id: 'direction', selected: [] }])
    assert.match(result.note, pattern)
  }
})

test('rethrows unrelated failures and never swallows cancellation of the turn', async () => {
  const boom = Object.assign(new Error('boom'), { code: 'PROVIDER_ERROR' })
  const h1 = makeHarness(boom)
  await assert.rejects(() => h1.call(), /boom/)

  const h2 = makeHarness(boom)
  h2.controller.abort()
  await assert.rejects(() => h2.call(), /boom/)
})

test('does not mislabel an empty answers response as a user skip', async () => {
  const h = makeHarness({ answers: [] })
  const result = await h.call()
  assert.deepEqual(result.answers, [])
  assert.match(result.note, /没有返回任何回答/)
  assert.doesNotMatch(result.note, /用户跳过了/)
})
