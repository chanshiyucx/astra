"use client";

import { useEffect, useState, type RefObject } from "react";

import { formatTime } from "@/lib/timeline";

const RATES = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5];

type Props = {
  audioRef: RefObject<HTMLAudioElement | null>;
  /** Seconds, shown until the audio metadata loads. */
  initialDuration: number;
  onTogglePlay: () => void;
  onPrevSentence: () => void;
  onNextSentence: () => void;
};

export function PlayerBar({ audioRef, initialDuration, onTogglePlay, onPrevSentence, onNextSentence }: Props) {
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(initialDuration);
  const [rate, setRate] = useState(1);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    const sync = () => {
      setPlaying(!audio.paused);
      setTime(audio.currentTime);
      if (Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    };
    const events = ["play", "pause", "ended", "seeked", "timeupdate", "loadedmetadata", "durationchange"];
    events.forEach((name) => audio.addEventListener(name, sync));
    return () => events.forEach((name) => audio.removeEventListener(name, sync));
  }, [audioRef]);

  const changeRate = (value: number) => {
    setRate(value);
    if (audioRef.current) {
      audioRef.current.playbackRate = value;
    }
  };

  return (
    <div className="border-t border-highlight-med bg-surface px-6 pt-3 pb-4">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-3 font-mono text-xs text-subtle">
          <span className="w-12 text-right">{formatTime(time)}</span>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(time, duration || 0)}
            onChange={(e) => {
              if (audioRef.current) {
                audioRef.current.currentTime = Number(e.target.value);
              }
            }}
            className="h-1 flex-1 cursor-pointer accent-iris"
            aria-label="播放进度"
          />
          <span className="w-12">{formatTime(duration)}</span>
        </div>

        <div className="mt-3 grid grid-cols-3 items-center">
          <span className="text-xs text-muted max-sm:invisible">空格 播放/暂停 · ← → 切换句子</span>
          <div className="flex items-center justify-center gap-4">
            <IconButton label="上一句" onClick={onPrevSentence}>
              <path d="M6 5v14M18 6l-8.5 6L18 18z" />
            </IconButton>
            <button
              type="button"
              onClick={onTogglePlay}
              className="flex size-11 items-center justify-center rounded-full bg-iris text-surface transition-opacity hover:opacity-90"
              aria-label={playing ? "暂停" : "播放"}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13l10.5-6.5z" />}
              </svg>
            </button>
            <IconButton label="下一句" onClick={onNextSentence}>
              <path d="M18 5v14M6 6l8.5 6L6 18z" />
            </IconButton>
          </div>
          <div className="flex justify-end">
            <select
              value={rate}
              onChange={(e) => changeRate(Number(e.target.value))}
              className="rounded-md border border-highlight-med bg-base px-2 py-1 font-mono text-xs text-text"
              aria-label="播放速度"
            >
              {RATES.map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full p-2 text-subtle transition-colors hover:bg-overlay hover:text-text"
      aria-label={label}
      title={label}
    >
      <svg className="size-5" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}
