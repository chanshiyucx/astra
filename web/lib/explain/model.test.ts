import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  cleanExplanation,
  explanationAt,
  findSurface,
  NO_EXPLANATIONS,
  removeExplanation,
  saveExplanation,
  splitRanges,
  surfaceRanges,
  type ExplanationEntry,
  type RawExplanation,
} from './model.ts'
import { explainInput } from './prompt.ts'

const SENTENCE = 'I’m usually running late and today is no exception!'

const example = (en: string) => ({ en, zh: '例句' })

describe('findSurface', () => {
  it('keeps an exact match', () => {
    assert.equal(findSurface(SENTENCE, 'running late'), 'running late')
  })

  it('returns the sentence’s own spelling for a case or apostrophe mismatch', () => {
    assert.equal(findSurface(SENTENCE, "i'm usually"), 'I’m usually')
  })

  it('prefers word boundaries over matches inside another word', () => {
    assert.equal(
      findSurface('It was well made, As well.', 'as well'),
      'As well',
    )
  })

  it('rejects partial words even after normalizing case', () => {
    assert.equal(findSurface('It was well made.', 'as well'), null)
    assert.equal(findSurface('It WAS WELL made.', 'as well'), null)
    assert.equal(findSurface('We got away.', 'got a'), null)
    assert.equal(
      findSurface('I’m terrible at this.', "'m terrible"),
      '’m terrible',
    )
  })

  it('returns null for words not in the sentence', () => {
    assert.equal(findSurface(SENTENCE, 'run late'), null)
    assert.equal(findSurface(SENTENCE, '  '), null)
    assert.equal(findSurface(SENTENCE, null), null)
  })
})

describe('cleanExplanation', () => {
  const raw = (chunks: RawExplanation['chunks']): RawExplanation => ({
    translation: ' 我平时就总赶时间，今天也不例外！ ',
    chunks,
    grammar: '   ',
  })

  it('trims text and turns blank notes into null', () => {
    const result = cleanExplanation(
      raw([
        {
          phrase: ' run late ',
          surface: 'running late',
          meaning: ' 快要迟到 ',
          note: '',
          examples: [
            example('Sorry, I’m running late.'),
            example('We’re late.'),
          ],
        },
      ]),
      SENTENCE,
    )
    assert.equal(result.translation, '我平时就总赶时间，今天也不例外！')
    assert.equal(result.grammar, null)
    assert.deepEqual(result.chunks[0], {
      phrase: 'run late',
      surface: 'running late',
      meaning: '快要迟到',
      note: null,
      examples: [example('Sorry, I’m running late.'), example('We’re late.')],
    })
  })

  it('keeps a chunk whose surface is not in the sentence, without a highlight', () => {
    const result = cleanExplanation(
      raw([
        {
          phrase: 'no exception',
          surface: 'not an exception',
          meaning: '不例外',
          examples: [example('a')],
        },
      ]),
      SENTENCE,
    )
    assert.equal(result.chunks[0].surface, null)
  })

  it('caps chunks at four and examples at two, and drops empty chunks', () => {
    const chunk = (phrase: string) => ({
      phrase,
      surface: null,
      meaning: '义',
      examples: [example('1'), example('2'), example('3')],
    })
    const result = cleanExplanation(
      raw([
        chunk(''),
        chunk('a'),
        chunk('b'),
        chunk('c'),
        chunk('d'),
        chunk('e'),
      ]),
      SENTENCE,
    )
    assert.deepEqual(
      result.chunks.map((c) => c.phrase),
      ['a', 'b', 'c', 'd'],
    )
    assert.equal(result.chunks[0].examples.length, 2)
  })

  it('accepts a sentence with nothing worth learning', () => {
    assert.deepEqual(cleanExplanation(raw([]), SENTENCE).chunks, [])
  })
})

const stored = (sentence: number, text: string, at = 'a') =>
  ({
    sentence,
    text,
    at,
    model: 'm',
    prompt: 1,
    result: { translation: '译', chunks: [], grammar: null },
  }) satisfies ExplanationEntry

describe('saveExplanation', () => {
  it('replaces the same sentence and text, keeps others, and sorts by id', () => {
    let file = saveExplanation(NO_EXPLANATIONS, stored(5, 'five'))
    file = saveExplanation(file, stored(2, 'two'))
    file = saveExplanation(file, stored(5, 'five', 'b'))
    // Re-alignment may reuse an id for a different sentence.
    file = saveExplanation(file, stored(5, 'other'))
    assert.deepEqual(
      file.items.map((e) => [e.sentence, e.text, e.at]),
      [
        [2, 'two', 'a'],
        [5, 'five', 'b'],
        [5, 'other', 'a'],
      ],
    )
  })

  it('replaces the explanation re-alignment moved to this sentence', () => {
    const file = { schema: 1 as const, items: [stored(3, 'moved')] }
    const sentences = [{ id: 7, text: 'moved' }]
    const shown = explanationAt(file, sentences, 7)
    assert.equal(shown?.sentence, 3)
    assert.deepEqual(
      saveExplanation(file, stored(7, 'moved', 'b'), shown).items.map((e) => [
        e.sentence,
        e.at,
      ]),
      [[7, 'b']],
    )
  })
})

describe('removeExplanation', () => {
  it('removes only the entry saved with that id and text', () => {
    const file = {
      schema: 1 as const,
      items: [stored(2, 'two'), stored(5, 'five'), stored(5, 'other')],
    }
    assert.deepEqual(
      removeExplanation(file, { sentence: 5, text: 'five' }).items.map(
        (e) => e.text,
      ),
      ['two', 'other'],
    )
    assert.equal(
      removeExplanation(file, { sentence: 9, text: 'two' }).items.length,
      3,
    )
  })
})

describe('surfaceRanges', () => {
  it('finds each surface once, skipping overlaps', () => {
    assert.deepEqual(
      surfaceRanges(SENTENCE, [
        { surface: 'no exception' },
        { surface: 'running late' },
        { surface: 'late and' },
        { surface: null },
      ]),
      [
        [12, 24],
        [38, 50],
      ],
    )
  })

  it('never falls back to a partial word when the real match overlaps', () => {
    assert.deepEqual(
      surfaceRanges('It was well made, as well as cheap.', [
        { surface: 'as well as' },
        { surface: 'as well' },
      ]),
      [[18, 28]],
    )
  })

  it('prefers word-boundary occurrences when highlighting phrases', () => {
    assert.deepEqual(
      surfaceRanges('It was well made, as well.', [{ surface: 'as well' }]),
      [[18, 25]],
    )
  })

  it('allows contractions starting at an apostrophe', () => {
    assert.deepEqual(
      surfaceRanges('I’m terrible at this.', [{ surface: '’m terrible' }]),
      [[1, 12]],
    )
  })
})

describe('explainInput', () => {
  it('rejects missing and stale targets before constructing context', () => {
    const sentences = [{ id: 7, text: 'Current.' }]
    for (const sentence of [
      { id: 8, text: 'Missing.' },
      { id: 7, text: 'Old.' },
    ]) {
      assert.throws(
        () => explainInput({ title: 'T', sentences, sentence }),
        /missing or has changed/,
      )
    }
  })

  it('gives two sentences before and one after, without markers', () => {
    const sentences = [
      { id: 0, text: 'One.' },
      { id: 1, text: '[start of story]' },
      { id: 2, text: 'Two.' },
      { id: 3, text: 'Target.' },
      { id: 4, text: 'Four.' },
      { id: 5, text: 'Five.' },
    ]
    assert.equal(
      explainInput({ title: 'T', sentences, sentence: { ...sentences[3] } }),
      'Lesson: T\nContext before: Two.\nTarget: Target.\nContext after: Four.',
    )
    assert.equal(
      explainInput({ title: 'T', sentences, sentence: sentences[0] }),
      'Lesson: T\nTarget: One.',
    )
  })
})

describe('splitRanges', () => {
  it('cuts a word at a range that starts inside it', () => {
    // "I’m terrible": the range "’m terrible" starts inside the word "I’m".
    assert.deepEqual(splitRanges(0, 3, [[1, 12]]), [
      [0, 1, false],
      [1, 3, true],
    ])
  })

  it('marks a gap inside a range and leaves one outside alone', () => {
    assert.deepEqual(
      splitRanges(3, 4, [
        [1, 12],
        [20, 25],
      ]),
      [[3, 4, true]],
    )
    assert.deepEqual(splitRanges(12, 13, [[1, 12]]), [[12, 13, false]])
  })

  it('splits around several ranges', () => {
    assert.deepEqual(
      splitRanges(0, 10, [
        [2, 4],
        [6, 8],
      ]),
      [
        [0, 2, false],
        [2, 4, true],
        [4, 6, false],
        [6, 8, true],
        [8, 10, false],
      ],
    )
  })
})
