import type { Route } from 'next'
import Link from 'next/link'
import { Logo } from '@/components/shell/logo'
import { MobileHeader } from '@/components/shell/nav'
import { ResumeLesson } from '@/components/shell/resume-lesson'
import { cn } from '@/lib/cn'
import { getCatalog } from '@/lib/content'
import { formatTime } from '@/lib/timeline'

export default async function Home() {
  const { lessons } = await getCatalog()
  const first = lessons[0]
  return (
    <>
      <ResumeLesson lessons={lessons.map((l) => l.id)} />
      <MobileHeader title="英语听力与跟读" />
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-10 text-center">
        <div className="my-auto flex flex-col items-center pb-[6dvh]">
          <div className="mb-3 flex items-center gap-4" aria-hidden>
            <SoundWave />
            <Logo className="size-13 rounded-2xl shadow-card" />
            <SoundWave mirrored />
          </div>
          {first ? (
            <>
              <Link
                href={`/lessons/${first.id}` as Route}
                className="group mt-10 inline-flex items-center gap-3 rounded-full bg-text px-6 py-3 text-sm font-bold text-surface shadow-card transition hover:bg-accent motion-safe:active:scale-95"
              >
                开始第一课
                <svg
                  aria-hidden
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="transition-transform motion-safe:group-hover:translate-x-1"
                >
                  <path d="M2 8h12m-5-5 5 5-5 5" />
                </svg>
              </Link>
              <p className="mt-4 text-xs text-subtle">
                <span lang="en">{first.title}</span> ·{' '}
                <span className="font-mono">
                  {formatTime(first.duration / 1000)}
                </span>
              </p>
            </>
          ) : (
            <p className="mt-10 text-sm text-subtle">还没有课程</p>
          )}
        </div>
      </div>
    </>
  )
}

function SoundWave({ mirrored = false }: { mirrored?: boolean }) {
  return (
    <svg
      viewBox="0 0 96 48"
      className={cn(
        'w-[23vw] max-w-24 text-accent',
        mirrored && '-scale-x-100',
      )}
      fill="currentColor"
    >
      {[2, 3, 5, 3, 7, 11, 6, 14, 22, 12, 6, 17, 30, 42, 24, 11, 20, 9, 5].map(
        (height, i) => (
          <rect
            key={i}
            x={i * 5 + 2}
            y={24 - height / 2}
            width="2.5"
            height={height}
            rx="1.25"
            opacity={0.14 + i * 0.032}
          />
        ),
      )}
    </svg>
  )
}
