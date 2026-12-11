import "server-only";

import { cacheLife } from "next/cache";

/** Lesson files live outside the app (R2 in production), laid out by `python -m align publish`. */

export type Word = {
  text: string;
  /** Offsets into the sentence text. */
  charStart: number;
  charEnd: number;
  /** Milliseconds; null for words that are not spoken, such as "[start of story]". */
  start: number | null;
  end: number | null;
  spell?: boolean;
  flags?: string[];
};

export type Sentence = {
  id: number;
  paragraphId: number;
  start: number | null;
  end: number | null;
  text: string;
  words: Word[];
};

export type Paragraph = {
  id: number;
  /** Stage directions such as "[start of story]". */
  marker: boolean;
  sentenceIds: number[];
};

export type Lesson = {
  schema: number;
  id: string;
  audio: string;
  duration: number;
  paragraphs: Paragraph[];
  sentences: Sentence[];
};

export type CatalogEntry = {
  id: string;
  title: string;
  duration: number;
  sentences: number;
};

export type Catalog = {
  schema: number;
  lessons: CatalogEntry[];
};

const LESSON_ID = /^[\w-]+$/;

export function assetUrl(path: string): string {
  const base = process.env.ASSETS_URL;
  if (!base) {
    throw new Error("ASSETS_URL is not set. Copy .env.example to .env.local.");
  }
  return `${base.replace(/\/+$/, "")}/${path}`;
}

export function audioUrl(lesson: Lesson): string {
  return assetUrl(`lessons/${lesson.id}/${lesson.audio}`);
}

export async function getCatalog(): Promise<Catalog> {
  "use cache";
  cacheLife("hours");
  const res = await fetch(assetUrl("catalog.json"));
  if (!res.ok) {
    throw new Error(`catalog.json: HTTP ${res.status}`);
  }
  return res.json();
}

export async function getLesson(id: string): Promise<Lesson | null> {
  "use cache";
  cacheLife("days");
  if (!LESSON_ID.test(id)) {
    return null;
  }
  const res = await fetch(assetUrl(`lessons/${id}/alignment.json`));
  if (res.status === 404 || res.status === 403) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`lessons/${id}/alignment.json: HTTP ${res.status}`);
  }
  return res.json();
}
