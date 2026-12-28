/**
 * dsh-thought-checkpoint — “思路校准”
 *
 * Lets the model stop at a genuine, unresolved fork before it commits to a
 * judgment. The opinionated part is the protocol: the model shows the common
 * ground and competing directions with their evidence and costs, without
 * recommending one, and the user chooses the direction.
 *
 * The plugin is deliberately host-only. It reuses DSH's native user-question
 * card (including its Markdown `detail` area and free-text answer) rather than
 * drawing a second modal or reading the model's private reasoning stream.
 */

export const name = 'thought-checkpoint'
export const inject = ['tools', 'systemPrompt', 'userQuestions', 'agents']

const HEADER = '思路校准'
const QUESTION_ID = 'direction'
const MIN_OPTIONS = 2
const MAX_OPTIONS = 4

const LIMITS = {
  question: 300,
  context: 2500,
  label: 48,
  evidence: 1000,
  cost: 600,
}

const PROMPT_SECTION = `## 思路校准（thought_checkpoint）

当你即将形成一个会实质影响结果的判断，而推理中确实出现了分歧节点时，先不要替用户收束，也不要先给结论或倾向。使用 thought_checkpoint 把这个分歧交给用户定方向，再继续。

“真正的分歧”须同时满足：你已经完成了能够自行完成的查证与分析；至少两条方向都有实质依据，会导向不同的结论、评价或论证主线；现有证据不能裁决，选择取决于用户的目标、标准或风险偏好。它校准的是判断的前提、评价标准、取舍或论证主线，不是“先做哪一步”、是否行动或权限请求。

不是每次选择都要问。可查证的事实、低风险且差别不大的常规选择、用户已经明确决定的事，以及执行确认或权限请求，都按原有规则处理，不要调用该工具。同一轮最多校准一次：遇到多个分歧时，只问对结论或主线影响最大的一个，其余按你的最佳判断推进并标明暂定前提；同一个已经回答过的分歧不要重复询问。

调用时，将 context 用四个短段写清：共同前提、核心争点、已核对的证据、为何现在定方向。每个方向写清 evidence 与 cost。不要先给推荐，不要给任何选项标“推荐”，也不要用顺序暗示偏好。只给可检验的摘要，不要倾倒原始思维链。拿到用户的选择或补充后，把它作为继续推理的前提；如果用户跳过或关闭，不要把某个方向说成用户已选，本轮不得再次弹窗重问这个分歧，只能明确标注为暂定假设，或把未决分歧留给用户。`

const TOOL_DESCRIPTION = `在真正未决的分歧节点先问用户方向，而不是先给出判断。只在以下条件同时成立时使用：你已完成必要查证；至少两条有实质依据的方向会导向不同的结论、评价或论证主线；事实无法裁决，选择取决于用户的目标或标准。

这是判断前的方向校准，不是执行确认或权限请求。可查证的事实、低风险常规选择、已经明确的要求、下一步使用哪个工具，都不要用它。不要先输出结论或倾向，不要给选项标“推荐”。用 context 概括共同前提、争点与关键证据，并在每个选项中写清 evidence 与 cost。用户选择或补充后，把它当作前提继续原任务。空 selected 且无 custom 表示用户跳过或关闭，不能当作对某个方向的选择。子代理不能直接向用户提问，应将此类分歧写入最终报告。

同一轮最多调用一次；若本轮已经出现过一次思路校准，其他分歧由你按最佳判断处理并标明暂定前提，不要再次弹窗。用户跳过或关闭后，本轮也不要再次询问这个分歧。`

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['question', 'context', 'options'],
  properties: {
    question: {
      type: 'string',
      description:
        '一句中性的方向问题，让用户选择接下来沿哪种理解、评价标准、论证主线或研究取向推进。不要写成“先做哪个”的执行问题，不要写结论，也不要在问题里暗示偏好。',
    },
    context: {
      type: 'string',
      description:
        '给用户看的简短分歧说明（Markdown，建议 150–400 字），用四个短段写清：共同前提、核心争点、已经核对的关键证据、为何现在要定方向。只写可检验的摘要；不要复述完整原始思维链，不要先写倾向或结论。',
    },
    options: {
      type: 'array',
      minItems: MIN_OPTIONS,
      maxItems: MAX_OPTIONS,
      description:
        '2–4 个真实可走的竞争方向，顺序保持中性；不要把任务顺序、是否继续这类执行确认或权限请求放进来。',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'evidence', 'cost'],
        properties: {
          label: {
            type: 'string',
            description: '短标签（建议 30 字内），描述这个方向本身；不要加“推荐”，也不要用顺序暗示偏好。',
          },
          evidence: {
            type: 'string',
            description: '支持这个方向的最强依据，一到两句：事实、证据或推理要点。',
          },
          cost: {
            type: 'string',
            description: '选择这个方向要付出的代价、风险、反证，或它必须依赖的假设，一到两句。',
          },
        },
      },
    },
  },
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answers'],
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'selected'],
        properties: {
          id: { type: 'string' },
          selected: { type: 'array', items: { type: 'string' } },
          custom: { type: 'string' },
        },
      },
    },
    note: { type: 'string' },
  },
}

function invalid(message) {
  throw new Error(`thought_checkpoint 参数不符合要求：${message}`)
}

function text(value, field, limit) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalid(`${field} 必须是非空字符串`)
  }
  const trimmed = value.trim()
  if (Array.from(trimmed).length > limit) {
    invalid(`${field} 超过 ${limit} 字符；请压缩成给用户看的要点`)
  }
  return trimmed
}

function inline(value) {
  return value.replace(/\s+/g, ' ').trim()
}

function normalizeArguments(args) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    invalid('调用参数必须是一个对象')
  }
  if (!Array.isArray(args.options)) invalid('options 必须是数组')
  if (args.options.length < MIN_OPTIONS || args.options.length > MAX_OPTIONS) {
    invalid(`options 必须包含 ${MIN_OPTIONS}–${MAX_OPTIONS} 个真实可走的方向`)
  }

  const question = text(args.question, 'question', LIMITS.question)
  const context = text(args.context, 'context', LIMITS.context)

  const options = args.options.map((option, index) => {
    if (option === null || typeof option !== 'object' || Array.isArray(option)) {
      invalid(`options[${index}] 必须是对象`)
    }
    return {
      label: inline(text(option.label, `options[${index}].label`, LIMITS.label)),
      evidence: text(option.evidence, `options[${index}].evidence`, LIMITS.evidence),
      cost: text(option.cost, `options[${index}].cost`, LIMITS.cost),
    }
  })

  if (new Set(options.map(option => option.label)).size !== options.length) {
    invalid('options 的 label 必须互不相同，避免把两个方向混成同一个选项')
  }

  const recommendedSuffix = /\s*[（(]\s*(?:recommended|推荐)\s*[)）]\s*$/i
  if (options.some(option => recommendedSuffix.test(option.label))) {
    invalid(
      '不要在 options.label 上加“推荐”标记。这个工具要求在判断形成前先呈现分歧与依据，不预设推荐，也不预选任何一项',
    )
  }

  return { question, context, options }
}

function detailFor({ context, options }) {
  const lines = [
    '**判断前的分歧点，不是执行确认。**',
    '',
    context,
    '',
  ]
  options.forEach((option, index) => {
    lines.push(`**方向 ${index + 1} · ${option.label}**`)
    lines.push('')
    lines.push(`依据：${option.evidence}`)
    lines.push('')
    lines.push(`代价或风险：${option.cost}`)
    lines.push('')
  })
  return lines.join('\n').trim()
}

function requestFor({ question, context, options }) {
  return {
    id: QUESTION_ID,
    header: HEADER,
    question,
    detail: detailFor({ context, options }),
    // Evidence and cost live in the scrollable Markdown detail above. Keeping
    // them out of option.description avoids the native card's two-line clip
    // cutting off the cost before the user sees it.
    options: options.map(option => ({ label: option.label })),
  }
}

function skipped(note) {
  return {
    answers: [{ id: QUESTION_ID, selected: [] }],
    ...(note ? { note } : {}),
  }
}

function isSkipped(answer) {
  return answer.answers.length > 0 && answer.answers.every(item =>
    Array.isArray(item.selected) && item.selected.length === 0
    && (typeof item.custom !== 'string' || item.custom.trim().length === 0))
}

function copyAnswer(answer) {
  return answer.answers.map(item => ({
    id: item.id,
    selected: [...item.selected],
    ...(typeof item.custom === 'string' && item.custom.trim().length > 0
      ? { custom: item.custom.trim() }
      : {}),
  }))
}

function currentTurn(ctx, agent) {
  try {
    const boundary = ctx.agents.turnBoundaryOf(agent.session)
    return Number.isInteger(boundary?.lastTurn) ? boundary.lastTurn : undefined
  } catch {
    return undefined
  }
}

export function apply(ctx) {
  const askedTurns = new WeakMap()

  ctx.systemPrompt.section({
    name: 'thought-checkpoint',
    order: 4100,
    text: PROMPT_SECTION,
  })

  ctx.tools.register({
    name: 'thought_checkpoint',
    host: 'independent',
    description: TOOL_DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const normalized = normalizeArguments(args)
      const question = requestFor(normalized)

      const turn = exec.agent === undefined ? undefined : currentTurn(ctx, exec.agent)
      if (turn !== undefined && askedTurns.get(exec.agent) === turn) {
        return {
          answers: [{ id: QUESTION_ID, selected: [] }],
          note: '本轮已经进行过一次思路校准，本条不弹窗。请按已有用户回答或明确标注的暂定前提继续，不要在同一轮再次打断用户。',
        }
      }
      if (turn !== undefined) askedTurns.set(exec.agent, turn)

      let answer
      try {
        answer = await ctx.userQuestions.ask({
          questions: [question],
          ...(exec.agent !== undefined ? { agent: exec.agent } : {}),
          signal: exec.signal,
        })
      } catch (error) {
        if (exec.signal?.aborted) throw error
        const code = error !== null && typeof error === 'object' ? error.code : undefined

        if (code === 'ASK_CANCELLED') {
          return skipped(
            '用户关闭了弹窗，没有给出方向。本轮不要再次弹窗问这个分歧；不要把关闭当成对任何方向的选择。'
            + '可以把未决分歧留给用户，或在明确标注为暂定假设后继续。',
          )
        }
        if (code === 'DELEGATED_CALLER') {
          return skipped('当前是子代理，不能直接向用户提问。把这个未决分歧写进最终报告，交给主对话处理。')
        }
        if (code === 'NO_PROVIDER' || code === 'CALLER_NOT_LIVE') {
          return skipped('当前没有可用的用户问答界面。不要假设用户已经选了方向；请在回复里说明这个问题未能问到你。')
        }
        throw error
      }

      const answers = copyAnswer(answer)
      if (answers.length === 0) {
        return { answers, note: '提问没有返回任何回答，没有得到用户方向。不要假设用户已经选择。' }
      }
      if (isSkipped(answer)) {
        return {
          answers,
          note: '用户跳过了这个问题，没有给出方向。本轮不要再次弹窗问这个分歧；不要把跳过当成对任何方向的选择。'
            + '可以把未决分歧留给用户，或在明确标注为暂定假设后继续。',
        }
      }
      return { answers }
    },
  })
}
