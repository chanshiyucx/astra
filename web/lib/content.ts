import "server-only";

import { cacheLife } from "next/cache";

/** Lesson files live outside the app: pipeline/library/, synced to R2 in production. */

export type Word = {
  text: string;
  /** Offsets into the sentence text. */
  charStart: number;
  charEnd: number;
  /** Milliseconds; null for words that are not spoken, such as "[start of story]" or words the speaker skipped. */
  start: number | null;
  end: number | null;
  spell?: boolean;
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
  /** The lesson's directory name. */
  id: string;
  audio: string;
  duration: number;
  paragraphs: Paragraph[];
  sentences: Sentence[];
};

export type CatalogEntry = {
  /** URL slug, e.g. "0016-attending-an-exs-wedding". */
  id: string;
  /** Directory name, which is also the lesson's path in R2, e.g. "0016-Attending an Ex’s Wedding". */
  dir: string;
  /** Display title, exactly as written in the directory name, e.g. "Attending an Ex’s Wedding". */
  title: string;
  duration: number;
  sentences: number;
};

export type Catalog = {
  schema: number;
  lessons: CatalogEntry[];
};

/** Directory names may contain spaces and symbols such as "’", so every path segment is encoded. */
function lessonPath(dir: string, file: string): string {
  return `lessons/${encodeURIComponent(dir)}/${encodeURIComponent(file)}`;
}

/**
 * Caching is left to the "use cache" functions below. A fetch inside them would otherwise also land in
 * Next's fetch cache, which persists in .next/cache across builds (Vercel keeps it too), so a rebuild
 * after updating R2 could still render the old catalog.
 */
const NO_FETCH_CACHE: RequestInit = { cache: "no-store" };

/** The R2 bucket (pipeline/library/ synced by sync_r2.sh). `pnpm dev:local` sets ASSETS_URL to a local copy. */
const DEFAULT_ASSETS_URL = "https://assets.astra.shiyu.me";

export function assetUrl(path: string): string {
  const base = process.env.ASSETS_URL || DEFAULT_ASSETS_URL;
  return `${base.replace(/\/+$/, "")}/${path}`;
}

export function audioUrl(entry: CatalogEntry, lesson: Lesson): string {
  return assetUrl(lessonPath(entry.dir, lesson.audio));
}

export async function getCatalog(): Promise<Catalog> {
  "use cache";
  cacheLife("hours");
  const res = await fetch(assetUrl("catalog.json"), NO_FETCH_CACHE);
  if (!res.ok) {
    throw new Error(`catalog.json: HTTP ${res.status}`);
  }
  return res.json();
}

/** The catalog entry for a URL slug. */
export async function findLesson(id: string): Promise<CatalogEntry | null> {
  const { lessons } = await getCatalog();
  return lessons.find((entry) => entry.id === id) ?? null;
}

/** Only call with a `dir` from the catalog. */
export async function getLesson(dir: string): Promise<Lesson | null> {
  "use cache";
  cacheLife("days");
  const path = lessonPath(dir, "alignment.json");
  const res = await fetch(assetUrl(path), NO_FETCH_CACHE);
  if (res.status === 404 || res.status === 403) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`${path}: HTTP ${res.status}`);
  }
  return res.json();
}
