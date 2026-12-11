"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PlayerBar } from "@/components/reader/player-bar";
import { Transcript } from "@/components/reader/transcript";
import type { Lesson } from "@/lib/content";
import { lessonNumber } from "@/lib/lesson-id";
import { buildTimeline, indexAt } from "@/lib/timeline";

/** Start playback a little before a word or sentence so its onset is not clipped. */
const PREROLL_MS = 150;
/** "Previous sentence" restarts the current one if it has played this long. */
const RESTART_SENTENCE_MS = 1000;
/** After the reader scrolls by hand, stop following the audio for this long. */
const MANUAL_SCROLL_HOLD_MS = 4000;

type Props = {
  lesson: Lesson;
  title: string;
  audioSrc: string;
};

export function Reader({ lesson, title, audioSrc }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const manualScrollAt = useRef(0);

  const timeline = useMemo(() => buildTimeline(lesson.sentences), [lesson]);
  const wordStarts = useMemo(() => timeline.map((w) => w.start), [timeline]);
  const sentenceStarts = useMemo(
    () => lesson.sentences.flatMap((s) => (s.start == null ? [] : [s.start])),
    [lesson],
  );

  // Poll the audio clock every frame: `timeupdate` fires only ~4 times a second, too coarse for words.
  const [current, setCurrent] = useState(-1);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio) {
        setCurrent(indexAt(wordStarts, audio.currentTime * 1000));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [wordStarts]);

  const active = timeline[current];

  // Keep the current word in the comfortable middle of the view.
  useEffect(() => {
    const container = scrollRef.current;
    if (!active || !container || Date.now() - manualScrollAt.current < MANUAL_SCROLL_HOLD_MS) {
      return;
    }
    const el = container.querySelector<HTMLElement>("[data-current]");
    if (!el) {
      return;
    }
    const view = container.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    if (rect.top < view.top + view.height * 0.2 || rect.bottom > view.bottom - view.height * 0.3) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [active]);

  const seek = useCallback((ms: number, play: boolean) => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    audio.currentTime = Math.max(0, ms - PREROLL_MS) / 1000;
    manualScrollAt.current = 0;
    if (play) {
      void audio.play();
    }
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      if (audio.paused) {
        void audio.play();
      } else {
        audio.pause();
      }
    }
  }, []);

  const jumpSentence = useCallback(
    (direction: -1 | 1) => {
      const audio = audioRef.current;
      if (!audio || sentenceStarts.length === 0) {
        return;
      }
      const now = audio.currentTime * 1000;
      // A jump lands PREROLL_MS early; count that as already inside the target sentence.
      const i = indexAt(sentenceStarts, now + PREROLL_MS + 1);
      const restart = direction < 0 && i >= 0 && now - sentenceStarts[i] > RESTART_SENTENCE_MS;
      const target = Math.min(Math.max(restart ? i : i + direction, 0), sentenceStarts.length - 1);
      seek(sentenceStarts[target], !audio.paused);
    },
    [sentenceStarts, seek],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      // Leave keys to focused controls (Space on a button, arrows on the slider).
      if (e.target instanceof Element && e.target.closest("input, select, textarea, button, a, [contenteditable]")) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        jumpSentence(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        jumpSentence(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, jumpSentence]);

  const onWordClick = useCallback((ms: number) => seek(ms, true), [seek]);
  const onManualScroll = () => {
    manualScrollAt.current = Date.now();
  };

  return (
    <>
      <header className="flex items-baseline gap-3 border-b border-highlight-med px-6 py-3">
        <span className="font-mono text-xs text-muted">{lessonNumber(lesson.id)}</span>
        <h1 className="truncate font-semibold">{title}</h1>
      </header>
      <div ref={scrollRef} onWheel={onManualScroll} onTouchMove={onManualScroll} className="min-h-0 flex-1 overflow-y-auto">
        <Transcript
          lesson={lesson}
          currentSentence={active?.sentence ?? -1}
          currentWord={active?.word ?? -1}
          onWordClick={onWordClick}
        />
      </div>
      <PlayerBar
        audioRef={audioRef}
        initialDuration={lesson.duration / 1000}
        onTogglePlay={togglePlay}
        onPrevSentence={() => jumpSentence(-1)}
        onNextSentence={() => jumpSentence(1)}
      />
      <audio ref={audioRef} src={audioSrc} preload="metadata" />
    </>
  );
}
