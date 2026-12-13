// Made-up lessons for the end-to-end tests, so they never depend on R2.
import type { Catalog, Lesson, Sentence } from '../lib/schema.ts'

export const APP_PORT = 3100
export const ASSETS_PORT = 3101
export const ASSETS_URL = `http://127.0.0.1:${ASSETS_PORT}`

const WORD_MS = 400
const SENTENCE_GAP_MS = 300
const TAIL_MS = 1000

type Draft = { id: string; dir: string; title: string; paragraphs: string[][] }

/** Times every word in order; a bracketed paragraph becomes an untimed marker. */
function align({ dir, paragraphs }: Draft): Lesson {
  const sentences: Sentence[] = []
  let at = SENTENCE_GAP_MS
  const marked = paragraphs.map((texts, paragraphId) => {
    const marker = texts.every((text) => /^\[.*\]$/.test(text))
    const sentenceIds = texts.map((text) => {
      const words = [...text.matchAll(/[\w’']+/g)].map((m) => {
        const timed = marker ? null : at
        if (!marker) at += WORD_MS
        return {
          text: m[0],
          charStart: m.index,
          charEnd: m.index + m[0].length,
          start: timed,
          end: timed === null ? null : timed + WORD_MS,
        }
      })
      const sentence: Sentence = {
        id: sentences.length,
        paragraphId,
        start: words[0].start,
        end: words.at(-1)!.end,
        text,
        words,
      }
      sentences.push(sentence)
      if (!marker) at += SENTENCE_GAP_MS
      return sentence.id
    })
    return { id: paragraphId, marker, sentenceIds }
  })
  return {
    schema: 1,
    id: dir,
    audio: 'audio.wav',
    duration: at + TAIL_MS,
    paragraphs: marked,
    sentences,
  }
}

const drafts: Draft[] = [
  {
    id: '0001-morning-routine',
    dir: '0001-Morning Routine',
    title: 'Morning Routine',
    paragraphs: [
      ['[Start of story]'],
      [
        'My alarm goes off at six thirty.',
        'I usually end up hitting snooze twice.',
      ],
      ['Then I drag myself out of bed.', 'I brush my teeth and wash my face.'],
      ['Breakfast is just coffee and toast.'],
    ],
  },
  {
    id: '0002-evening-walk',
    dir: '0002-Evening Walk',
    title: 'Evening Walk',
    paragraphs: [['After dinner we take a short walk.', 'The air is cool.']],
  },
]

export const LESSONS = drafts.map((draft) => ({
  ...draft,
  lesson: align(draft),
}))

export const [MORNING, EVENING] = LESSONS

export const CATALOG: Catalog = {
  schema: 1,
  lessons: LESSONS.map(({ id, dir, title, lesson }) => ({
    id,
    dir,
    title,
    duration: lesson.duration,
    sentences: lesson.sentences.length,
  })),
}

export function audioUrl({ dir }: Draft): string {
  return `${ASSETS_URL}/lessons/${encodeURIComponent(dir)}/audio.wav`
}

/** Silent 8 kHz mono 8-bit PCM, long enough to play the whole lesson. */
export function silentWav(ms: number): Buffer {
  const rate = 8000
  const samples = Math.ceil((rate * ms) / 1000)
  const wav = Buffer.alloc(44 + samples, 128)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + samples, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16) // fmt chunk size
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(1, 22) // mono
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate, 28) // bytes per second
  wav.writeUInt16LE(1, 32) // block align
  wav.writeUInt16LE(8, 34) // bits per sample
  wav.write('data', 36)
  wav.writeUInt32LE(samples, 40)
  return wav
}
