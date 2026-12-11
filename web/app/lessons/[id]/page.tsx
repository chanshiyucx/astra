import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Reader } from "@/components/reader/reader";
import { audioUrl, getCatalog, getLesson } from "@/lib/content";

export async function generateStaticParams() {
  const { lessons } = await getCatalog();
  // Cache Components needs at least one entry; an unknown id renders notFound().
  return lessons.length > 0 ? lessons.map((lesson) => ({ id: lesson.id })) : [{ id: "__none__" }];
}

export async function generateMetadata({ params }: PageProps<"/lessons/[id]">): Promise<Metadata> {
  const { id } = await params;
  const entry = (await getCatalog()).lessons.find((lesson) => lesson.id === id);
  return { title: entry?.title ?? id };
}

export default function LessonPage({ params }: PageProps<"/lessons/[id]">) {
  return (
    <Suspense fallback={<ReaderSkeleton />}>
      <LessonReader params={params} />
    </Suspense>
  );
}

async function LessonReader({ params }: Pick<PageProps<"/lessons/[id]">, "params">) {
  const { id } = await params;
  const [lesson, catalog] = await Promise.all([getLesson(id), getCatalog()]);
  if (!lesson) {
    notFound();
  }
  const title = catalog.lessons.find((entry) => entry.id === id)?.title ?? `Lesson ${id}`;
  return <Reader key={lesson.id} lesson={lesson} title={title} audioSrc={audioUrl(lesson)} />;
}

function ReaderSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-6 py-10" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="h-5 animate-pulse rounded bg-overlay" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}
