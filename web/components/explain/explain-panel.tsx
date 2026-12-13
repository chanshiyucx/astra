'use client'

import { AIFilled } from '@mingcute/react/core-filled/ai'
import { PlayFilled } from '@mingcute/react/core-filled/play'
import { StarFilled } from '@mingcute/react/core-filled/star'
import { CloseRegular } from '@mingcute/react/core-regular/close'
import { LeftRegular } from '@mingcute/react/core-regular/left'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { RightRegular } from '@mingcute/react/core-regular/right'
import { StarRegular } from '@mingcute/react/core-regular/star'
import type { ReactNode } from 'react'
import { ExplainBody, ExplainLoading } from '@/components/explain/explain-body'
import {
  ExplanationActions,
  ToolButton,
} from '@/components/explain/explanation-actions'
import { highlightPhrases, phraseRanges } from '@/components/explain/phrase'
import type { ExplainRequestState } from '@/components/explain/use-explanations'
import { cn } from '@/lib/cn'
import type { ExplanationEntry } from '@/lib/explain/model'

type Props = {
  sentence: { id: number; text: string }
  entry: ExplanationEntry | undefined
  request: ExplainRequestState | undefined
  canExplain: boolean
  favorite: boolean
  onFavorite: (() => void) | null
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

      {/* Keyed by sentence to reset scroll and armed confirm while keeping the panel mounted. */}
      <div
        key={sentence.id}
        className="explain-content min-h-0 flex-1 overflow-x-clip overflow-y-auto overscroll-contain px-5 pt-1 pb-6 xl:px-6"
      >
        <div className="flex flex-col gap-3">
          <p className="text-lg/relaxed italic">
            {highlightPhrases(sentence.text, phraseRanges(shown))}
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
          ) : (
            !request &&
            (canExplain ? (
              <PillButton onClick={onExplain}>
                <AIFilled size={13} aria-hidden className="text-iris" />
                Explain this sentence
              </PillButton>
            ) : (
              <p className="text-sm text-subtle">
                Explanations aren’t available right now.
              </p>
            ))
          )}
        </div>
      </div>
    </aside>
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
