'use client'

import { AIFilled } from '@mingcute/react/core-filled/ai'
import { PlayFilled } from '@mingcute/react/core-filled/play'
import { StarFilled } from '@mingcute/react/core-filled/star'
import { CloseRegular } from '@mingcute/react/core-regular/close'
import { Delete2Regular } from '@mingcute/react/core-regular/delete-2'
import { LeftRegular } from '@mingcute/react/core-regular/left'
import { Refresh2Regular } from '@mingcute/react/core-regular/refresh-2'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { RightRegular } from '@mingcute/react/core-regular/right'
import { StarRegular } from '@mingcute/react/core-regular/star'
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { PHRASE_UNDERLAY, phraseRanges } from '@/components/explain/phrase'
import type { ExplainRequestState } from '@/components/explain/use-explanations'
import { cn } from '@/lib/cn'
import {
  splitRanges,
  type Explanation,
  type ExplanationEntry,
} from '@/lib/explain/model'

type Props = {
  sentence: { id: number; text: string }
  entry: ExplanationEntry | undefined
  request: ExplainRequestState | undefined
  canExplain: boolean
  favorite: boolean
  /** Null when favorites are unavailable; the star is then hidden. */
  onFavorite: (() => void) | null
  /** This sentence's place among the lesson's explained sentences. */
  position: { index: number; total: number } | null
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onExplain: () => void
  onRegenerate: () => void
  onDelete: () => void
  onPlay: () => void
  onLoop: () => void
  className?: string
}

/** Beside the reader on wide screens, docked above the player bar otherwise. */
export function ExplainPanel({
  sentence,
  entry,
  request,
  canExplain,
  favorite,
  onFavorite,
  position,
  onPrev,
  onNext,
  onClose,
  onExplain,
  onRegenerate,
  onDelete,
  onPlay,
  onLoop,
  className,
}: Props) {
  const loading = request?.status === 'loading'
  // While a new one loads, the stored explanation is hidden with its actions.
  const shown = loading ? undefined : entry
  return (
    <aside
      aria-label="Sentence explanation"
      className={cn(
        'explain-panel flex min-h-0 flex-col bg-base transition-colors',
        'max-xl:max-h-[min(52dvh,32rem)] max-xl:rounded-t-2xl max-xl:border-t max-xl:border-highlight-med max-xl:shadow-sheet',
        'xl:w-96 xl:border-l xl:border-highlight-med',
        className,
      )}
    >
      <div aria-hidden className="flex justify-center pt-2 xl:hidden">
        <span className="h-1 w-9 rounded-full bg-highlight-high" />
      </div>
      <div className="flex items-center gap-0.5 py-0.5 pr-1.5 pl-2 xl:pt-3 xl:pl-4">
        <ToolButton
          label="Close explanation"
          onClick={onClose}
          className="size-11"
        >
          <CloseRegular size={18} aria-hidden />
        </ToolButton>
        <span className="flex-1" />
        {position && position.total > 1 && (
          <>
            <ToolButton
              label="Previous explained sentence"
              onClick={onPrev}
              className="size-11"
            >
              <LeftRegular size={16} aria-hidden />
            </ToolButton>
            <span className="font-mono text-2xs text-subtle tabular-nums">
              {position.index + 1} / {position.total}
            </span>
            <ToolButton
              label="Next explained sentence"
              onClick={onNext}
              className="size-11"
            >
              <RightRegular size={16} aria-hidden />
            </ToolButton>
          </>
        )}
      </div>

      {/* Keyed by sentence: switching resets the scroll and any armed confirm,
          while the panel itself stays put. */}
      <div
        key={sentence.id}
        className="explain-content min-h-0 flex-1 overflow-x-clip overflow-y-auto overscroll-contain px-5 pt-1 pb-6 xl:px-6"
      >
        <div className="flex flex-col gap-3">
          <p className="text-lg/relaxed italic">
            <HighlightedText
              text={sentence.text}
              ranges={phraseRanges(shown) ?? []}
            />
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <PillButton onClick={onPlay}>
              <PlayFilled size={12} aria-hidden />
              Play
            </PillButton>
            <PillButton onClick={onLoop}>
              <RepeatRegular size={13} aria-hidden />
              Loop
            </PillButton>
            <div className="-mr-1.5 ml-auto flex items-center gap-0.5">
              {onFavorite && (
                <ToolButton
                  label={favorite ? 'Remove favorite' : 'Add favorite'}
                  tip
                  pressed={favorite}
                  onClick={onFavorite}
                  className="text-gold hover:text-gold"
                >
                  {favorite ? (
                    <StarFilled size={16} aria-hidden />
                  ) : (
                    <StarRegular size={16} aria-hidden />
                  )}
                </ToolButton>
              )}
              {shown && (
                <ExplanationActions
                  deleting={request?.status === 'deleting'}
                  canExplain={canExplain}
                  onRegenerate={onRegenerate}
                  onDelete={onDelete}
                />
              )}
            </div>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {request?.status === 'error' && (
            <div role="alert" className="flex flex-col items-start gap-3">
              <p className="text-sm text-subtle">{request.message}</p>
              {!request.deleting && (
                <PillButton onClick={entry ? onRegenerate : onExplain}>
                  Try again
                </PillButton>
              )}
            </div>
          )}
          {loading ? (
            <ExplainLoading />
          ) : entry ? (
            <ExplainBody result={entry.result} />
          ) : request ? null : canExplain ? (
            <PillButton onClick={onExplain}>
              <AIFilled size={13} aria-hidden className="text-iris" />
              Explain this sentence
            </PillButton>
          ) : (
            <p className="text-sm text-subtle">
              Explanations aren’t available right now.
            </p>
          )}
        </div>
      </div>
    </aside>
  )
}

export function savedLabel(entry: ExplanationEntry) {
  const date = new Date(entry.at).toLocaleDateString('en', {
    month: 'short',
    day: 'numeric',
  })
  return `Explained ${date}`
}

/** Translation, phrases with examples, and a grammar note when there is one. */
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

function HighlightedText({
  text,
  ranges,
}: {
  text: string
  ranges: [number, number][]
}) {
  return splitRanges(0, text.length, ranges).map(([from, to, inside]) =>
    inside ? (
      <span key={from} className={PHRASE_UNDERLAY}>
        {text.slice(from, to)}
      </span>
    ) : (
      <Fragment key={from}>{text.slice(from, to)}</Fragment>
    ),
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

/** Regenerate (when explanations are on) and Delete, each asking once more. */
export function ExplanationActions({
  deleting,
  canExplain,
  onRegenerate,
  onDelete,
}: {
  deleting: boolean
  canExplain: boolean
  onRegenerate: () => void
  onDelete: () => void
}) {
  if (deleting) {
    return (
      <span role="status" className="text-xs text-subtle">
        Deleting…
      </span>
    )
  }
  return (
    <>
      {canExplain && (
        <ConfirmButton
          label="Regenerate"
          confirm="Regenerate?"
          tone="iris"
          onConfirm={onRegenerate}
        >
          <Refresh2Regular size={16} aria-hidden />
        </ConfirmButton>
      )}
      <ConfirmButton
        label="Delete explanation"
        confirm="Delete?"
        tone="love"
        onConfirm={onDelete}
      >
        <Delete2Regular size={16} aria-hidden />
      </ConfirmButton>
    </>
  )
}

function ToolButton({
  label,
  tip = false,
  align,
  pressed,
  onClick,
  className,
  children,
}: {
  label: string
  /** Shows the label as a tooltip on hover. */
  tip?: boolean
  /** Pins the tip's edge to the button's, for buttons near the panel edge. */
  align?: 'end'
  pressed?: boolean
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      data-tip={tip ? label : undefined}
      data-tip-align={align}
      onClick={onClick}
      className={cn(
        'grid size-9 place-items-center rounded-lg text-subtle transition [--tip-gap:1.75rem] hover:bg-overlay hover:text-text motion-safe:active:scale-90 xl:size-8',
        className,
      )}
    >
      {children}
    </button>
  )
}

const CONFIRM_TONE = {
  iris: 'bg-iris/14 text-iris hover:bg-iris/22',
  love: 'bg-love/12 text-love hover:bg-love/20',
}

/** Asks once more: the first click arms it, the second acts. Sits at a right edge. */
function ConfirmButton({
  label,
  confirm,
  tone,
  onConfirm,
  children,
}: {
  label: string
  /** The armed button's text, e.g. "Delete?". */
  confirm: string
  tone: keyof typeof CONFIRM_TONE
  onConfirm: () => void
  children: ReactNode
}) {
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(timer)
  }, [armed])

  if (!armed) {
    return (
      <ToolButton label={label} tip align="end" onClick={() => setArmed(true)}>
        {children}
      </ToolButton>
    )
  }
  return (
    <button
      type="button"
      aria-label={`Confirm: ${label}`}
      // Focus moves here so leaving it, or pressing Escape, cancels.
      autoFocus
      onBlur={() => setArmed(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setArmed(false)
        }
      }}
      onClick={() => {
        setArmed(false)
        onConfirm()
      }}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition motion-safe:active:scale-95 xl:h-8 [&_svg]:size-3.5',
        CONFIRM_TONE[tone],
      )}
    >
      {children}
      {confirm}
    </button>
  )
}

function PillButton({
  onClick,
  children,
}: {
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-highlight-med bg-surface px-3.5 text-xs text-text transition hover:bg-overlay motion-safe:active:scale-95 xl:h-8"
    >
      {children}
    </button>
  )
}

/** The ✦ after an explained sentence in the text. */
export function ExplainMark({
  active,
  onClick,
}: {
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label="Show explanation"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'mx-0.5 inline-grid size-5 -translate-y-1.5 cursor-pointer place-items-center rounded-md align-middle transition-colors select-none',
        active
          ? 'bg-iris text-surface dark:text-base'
          : 'text-iris hover:bg-iris/15',
      )}
    >
      <AIFilled size={12} aria-hidden />
    </button>
  )
}
