"use client";

import { Fragment, memo, useMemo, type MouseEvent } from "react";

import type { Lesson, Sentence } from "@/lib/content";

type Props = {
  lesson: Lesson;
  currentSentence: number;
  /** Index into the current sentence's words. */
  currentWord: number;
  onWordClick: (ms: number) => void;
};

export const Transcript = memo(function Transcript({ lesson, currentSentence, currentWord, onWordClick }: Props) {
  const sentences = useMemo(() => new Map(lesson.sentences.map((s) => [s.id, s])), [lesson]);

  // One handler for every word instead of one closure per word.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const word = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-start]") : null;
    if (word) {
      onWordClick(Number(word.dataset.start));
    }
  };

  return (
    <div lang="en" onClick={onClick} className="mx-auto max-w-3xl px-6 py-10 text-lg leading-9">
      {lesson.paragraphs.map((p) => (
        <p key={p.id} className={p.marker ? "my-6 text-center text-sm text-muted italic" : "mb-5"}>
          {p.sentenceIds.map((id, i) => (
            <Fragment key={id}>
              {i > 0 && " "}
              <SentenceText sentence={sentences.get(id)!} currentWord={id === currentSentence ? currentWord : -1} />
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  );
});

/** Only the sentence whose `currentWord` changed re-renders. */
const SentenceText = memo(function SentenceText({ sentence, currentWord }: { sentence: Sentence; currentWord: number }) {
  const { text, words } = sentence;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  words.forEach((w, i) => {
    if (w.charStart > cursor) {
      parts.push(text.slice(cursor, w.charStart));
    }
    const label = text.slice(w.charStart, w.charEnd);
    if (w.start == null) {
      parts.push(label);
    } else {
      const current = i === currentWord;
      parts.push(
        <span
          key={i}
          data-start={w.start}
          data-current={current || undefined}
          className={`cursor-pointer rounded-sm transition-colors duration-100 ${
            current ? "bg-love/15 text-love" : "hover:text-iris"
          }`}
        >
          {label}
        </span>,
      );
    }
    cursor = w.charEnd;
  });
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return (
    <span className={`-mx-1 box-decoration-clone rounded px-1 py-1 transition-colors ${currentWord >= 0 ? "bg-overlay" : ""}`}>
      {parts}
    </span>
  );
});
