import { AIFilled } from '@mingcute/react/core-filled/ai'
import type { ReactNode } from 'react'
import { PHRASE_UNDERLAY } from '@/components/explain/phrase'
import type { Explanation, ExplanationEntry } from '@/lib/explain/model'

const SAVED_DATE = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
})

export function savedLabel(entry: ExplanationEntry) {
  return `Explained ${SAVED_DATE.format(new Date(entry.at))}`
}

export function ExplainBody({ result }: { result: Explanation }) {
  return (
    <div className="flex flex-col gap-6 font-sans">
      <Section title="Translation">
        <p className="text-md/relaxed">{result.translation}</p>
      </Section>
      <Section title="Phrases & collocations">
        {result.chunks.length === 0 ? (
          <p className="text-sm text-subtle italic">
            Nothing here worth learning as a phrase.
          </p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(12.5rem,1fr))] gap-3">
            {result.chunks.map((chunk, i) => (
              <article
                key={`${i}-${chunk.phrase}`}
                className="flex flex-col gap-2.5 rounded-xl border border-highlight-med/70 bg-surface px-4 py-3.5 transition-colors"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-md/normal font-bold">
                    <span className={PHRASE_UNDERLAY}>{chunk.phrase}</span>
                  </span>
                  <span className="text-sm text-subtle">{chunk.meaning}</span>
                </div>
                {chunk.note && <p className="text-sm/relaxed">{chunk.note}</p>}
                <ul className="flex flex-col gap-2.5">
                  {chunk.examples.map((example, j) => (
                    <li
                      key={`${j}-${example.en}`}
                      className="grid grid-cols-[0.25rem_minmax(0,1fr)] gap-2.5"
                    >
                      <span
                        aria-hidden
                        className="mt-2.5 size-1 rounded-full bg-iris"
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-sm/relaxed">{example.en}</span>
                        <span className="text-xs/relaxed text-subtle">
                          {example.zh}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
      </Section>
      {result.grammar && (
        <Section title="Grammar">
          <p className="text-sm/relaxed">{result.grammar}</p>
        </Section>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-2xs font-bold tracking-wider text-subtle uppercase">
        {title}
      </h3>
      {children}
    </section>
  )
}

export function ExplainLoading() {
  return (
    <div className="flex flex-col gap-5" aria-live="polite">
      <p className="flex items-center gap-2 text-xs text-subtle">
        <AIFilled
          size={13}
          aria-hidden
          className="text-iris motion-safe:animate-pulse"
        />
        Reading the sentence in context…
      </p>
      <div
        aria-hidden
        className="flex flex-col gap-2.5 motion-safe:animate-pulse"
      >
        <span className="h-2.5 w-1/4 rounded-sm bg-overlay" />
        <span className="h-3.5 w-11/12 rounded-sm bg-overlay" />
        <span className="h-3.5 w-2/3 rounded-sm bg-overlay" />
        <span className="mt-3 h-28 rounded-xl bg-overlay" />
        <span className="h-28 rounded-xl bg-overlay" />
      </div>
    </div>
  )
}
