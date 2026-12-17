import type { PlainSentence } from '../sentence-records.ts'
import { EXAMPLES_PER_CHUNK, MAX_CHUNKS, type Explanation } from './model.ts'

const SYSTEM = `You help a native Chinese speaker (around B1–B2) learn spoken American English through listening and shadowing.

Analyze ONLY the target text. The surrounding sentences are context, for resolving meaning; never explain them.

translation: a natural Chinese rendering of the target text, not word-for-word.

chunks: the multi-word expressions in the target text that a learner can reuse in everyday conversation: phrasal verbs, collocations, fixed expressions, useful sentence patterns. Rank them by how useful they are in daily speech. Usually one to three; four only for a long, dense sentence.
- Skip single common words, names, literal word combinations whose meaning is just the sum of the words (e.g. "pour coffee"), and anything a B1 learner already knows.
- Return fewer chunks rather than weak ones. An empty list is right for a simple sentence.
- phrase: the dictionary form, with sb / sth / doing as placeholders (e.g. "end up doing sth").
- surface: the exact words as they appear in the target text, copied character for character, so they can be highlighted there.
- meaning: a short Chinese gloss.
- note: one short Chinese remark on usage, tone or a common mistake, only when it adds something a learner would not guess; otherwise null.
- examples: exactly two everyday spoken sentences, each under 15 words, in situations different from the original story, natural rather than textbook-like, each with a natural Chinese translation.

grammar: one or two Chinese sentences, only when the target text uses grammar a B1 learner would find unusual; otherwise null.

Be brief everywhere. Never restate the target text, explain your choices, or add encouragement. Do not use pinyin.`

const EXAMPLE_INPUT = `Lesson: Running Late Again
Context before: My alarm goes off at six thirty.
Target: I usually end up hitting snooze twice.
Context after: By the time I finally drag myself out of bed, I’m already running behind.`

const EXAMPLE_OUTPUT: Explanation = {
  translation: '我通常最后都会按两次贪睡键。',
  chunks: [
    {
      phrase: 'end up doing sth',
      surface: 'end up hitting',
      meaning: '最后（不知不觉）做了……',
      note: '强调结果不在计划之内，后面接动名词或地点。',
      examples: [
        {
          en: 'We ended up staying until midnight.',
          zh: '我们最后一直待到了半夜。',
        },
        {
          en: 'If you don’t book now, you’ll end up paying more.',
          zh: '现在不订，最后会花更多钱。',
        },
      ],
    },
    {
      phrase: 'hit snooze',
      surface: 'hitting snooze',
      meaning: '按贪睡键，再睡一会儿',
      note: null,
      examples: [
        {
          en: 'I hit snooze three times this morning.',
          zh: '我今早按了三次贪睡键。',
        },
        {
          en: 'Stop hitting snooze and just get up!',
          zh: '别再按贪睡了，赶紧起来！',
        },
      ],
    },
  ],
  grammar: null,
}

const nullableString = (description: string) => ({
  type: ['string', 'null'],
  description,
})

// Gemini enforces minItems/maxItems only; cleanExplanation enforces length limits.
const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    translation: {
      type: 'string',
      description: 'Natural Chinese translation, at most 40 characters.',
    },
    chunks: {
      type: 'array',
      maxItems: MAX_CHUNKS,
      items: {
        type: 'object',
        properties: {
          phrase: {
            type: 'string',
            description: 'Dictionary form with sb / sth / doing placeholders.',
          },
          surface: {
            type: 'string',
            description: 'Exact substring of the target text.',
          },
          meaning: {
            type: 'string',
            description: 'Chinese gloss, at most 12 characters.',
          },
          note: nullableString(
            'Chinese usage note, at most 30 characters, or null.',
          ),
          examples: {
            type: 'array',
            minItems: EXAMPLES_PER_CHUNK,
            maxItems: EXAMPLES_PER_CHUNK,
            items: {
              type: 'object',
              properties: {
                en: {
                  type: 'string',
                  description: 'Everyday spoken English, under 15 words.',
                },
                zh: {
                  type: 'string',
                  description: 'Natural Chinese translation.',
                },
              },
              required: ['en', 'zh'],
            },
          },
        },
        required: ['phrase', 'surface', 'meaning', 'note', 'examples'],
      },
    },
    grammar: nullableString(
      'Chinese grammar note, at most 50 characters, or null.',
    ),
  },
  required: ['translation', 'chunks', 'grammar'],
}

const CONTEXT_BEFORE = 2
const CONTEXT_AFTER = 1

// Bracketed lines such as "[start of story]" are markers, not speech.
const isSpeech = (text: string) => !/^\s*\[.*\]\s*$/.test(text)

export type ExplainTarget = {
  title: string
  sentences: PlainSentence[]
  /** The one of `sentences` to explain. */
  sentence: PlainSentence
}

export function explainInput({
  title,
  sentences,
  sentence,
}: ExplainTarget): string {
  const index = sentences.findIndex((s) => s.id === sentence.id)
  if (index === -1 || sentences[index].text !== sentence.text) {
    throw new Error(`Sentence ${sentence.id} is missing or has changed`)
  }
  const speech = (list: { text: string }[]) =>
    list
      .map((s) => s.text.trim())
      .filter(isSpeech)
      .join(' ')
  const before = speech(
    sentences.slice(Math.max(0, index - CONTEXT_BEFORE), index),
  )
  const after = speech(sentences.slice(index + 1, index + 1 + CONTEXT_AFTER))
  return [
    `Lesson: ${title}`,
    before && `Context before: ${before}`,
    `Target: ${sentence.text.trim()}`,
    after && `Context after: ${after}`,
  ]
    .filter(Boolean)
    .join('\n')
}

export function explainRequestBody(target: ExplainTarget) {
  return {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [
      { role: 'user', parts: [{ text: EXAMPLE_INPUT }] },
      { role: 'model', parts: [{ text: JSON.stringify(EXAMPLE_OUTPUT) }] },
      { role: 'user', parts: [{ text: explainInput(target) }] },
    ],
    generationConfig: {
      temperature: 0.4,
      // Thinking tokens count toward this limit.
      maxOutputTokens: 4096,
      responseMimeType: 'application/json',
      responseJsonSchema: RESPONSE_SCHEMA,
      thinkingConfig: { thinkingLevel: 'low' },
    },
  }
}
