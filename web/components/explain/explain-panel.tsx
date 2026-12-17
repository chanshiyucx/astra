'use client'

import { AIFilled } from '@mingcute/react/core-filled/ai'
import { PlayFilled } from '@mingcute/react/core-filled/play'
import { CloseRegular } from '@mingcute/react/core-regular/close'
import { LeftRegular } from '@mingcute/react/core-regular/left'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { RightRegular } from '@mingcute/react/core-regular/right'
import { useEffect, useEffectEvent, type ReactNode } from 'react'
import { ExplainBody, ExplainLoading } from '@/components/explain/explain-body'
import {
  ExplanationActions,
  ToolButton,
} from '@/components/explain/explanation-actions'
import { highlightPhrases, phraseRanges } from '@/components/explain/phrase'
import type { ExplainPanelModel } from '@/components/explain/use-explanations'
import { StarIcon } from '@/components/ui/star-icon'
import { cn } from '@/lib/cn'

type Props = {
  explain: ExplainPanelModel
  /** Called once the panel is laid out with a sentence, on opening and on each step. */
  onShow: (id: number) => void
  favorite: boolean
  onFavorite: (() => void) | null
  onPlay: () => void
  onLoop: () => void
  className?: string
}

export function ExplainPanel({
  explain,
  onShow,
  favorite,
  onFavorite,
  onPlay,
  onLoop,
  className,
}: Props) {
  const { sentence, entry, request, canExplain, position } = explain
  const loading = request?.status === 'loading'
  const shown = loading ? undefined : entry

  // The reader cannot do this itself: this component's chunk loads only after
  // the first open, so the reader has not shrunk yet when the sentence is set.
  const handleShow = useEffectEvent(onShow)
  useEffect(() => {
    handleShow(sentence.id)
  }, [sentence.id])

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
      <div className="flex items-center gap-0.5 py-0.5 pr-1.5 pl-2 xl:pt-3 xl:pl-4 xl:immersive:pr-16">
        <ToolButton
          label="Close explanation"
          onClick={explain.close}
          className="size-11"
        >
          <CloseRegular size={18} aria-hidden />
        </ToolButton>
        <span className="flex-1" />
        {position && position.total > 1 && (
          <>
            <ToolButton
              label="Previous explained sentence"
              onClick={() => explain.step(-1)}
              className="size-11"
            >
              <LeftRegular size={16} aria-hidden />
            </ToolButton>
            <span className="font-mono text-2xs text-subtle tabular-nums">
              {position.index + 1} / {position.total}
            </span>
            <ToolButton
              label="Next explained sentence"
              onClick={() => explain.step(1)}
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
                  <StarIcon filled={favorite} />
                </ToolButton>
              )}
              {shown && (
                <ExplanationActions
                  deleting={request?.status === 'deleting'}
                  canExplain={canExplain}
                  onRegenerate={explain.regenerate}
                  onDelete={explain.remove}
                />
              )}
            </div>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          <ExplainPanelBody explain={explain} />
        </div>
      </div>
    </aside>
  )
}

function ExplainPanelBody({ explain }: { explain: ExplainPanelModel }) {
  const { entry, request, canExplain } = explain
  if (request?.status === 'loading') return <ExplainLoading />
  return (
    <>
      {request?.status === 'error' && (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-sm text-subtle">{request.message}</p>
          {!request.deleting && (
            <PillButton onClick={entry ? explain.regenerate : explain.explain}>
              Try again
            </PillButton>
          )}
        </div>
      )}
      {entry && <ExplainBody result={entry.result} />}
      {!entry && !request && (
        <Unexplained onExplain={canExplain ? explain.explain : null} />
      )}
    </>
  )
}

/** Shown after a delete, when the panel stays on a sentence with no explanation. */
function Unexplained({ onExplain }: { onExplain: (() => void) | null }) {
  if (!onExplain) {
    return (
      <p className="text-sm text-subtle">
        Explanations aren’t available right now.
      </p>
    )
  }
  return (
    <PillButton onClick={onExplain}>
      <AIFilled size={13} aria-hidden className="text-iris" />
      Explain this sentence
    </PillButton>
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
