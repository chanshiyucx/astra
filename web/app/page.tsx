import { HomeStart } from '@/components/shell/home-start'
import { Logo } from '@/components/shell/logo'
import { MobileHeader } from '@/components/shell/nav'
import { cn } from '@/lib/cn'
import { getCatalog } from '@/lib/content'

export default async function Home() {
  const { lessons } = await getCatalog()
  return (
    <>
      <MobileHeader title="Astra" />
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-10 text-center">
        <div className="my-auto flex flex-col items-center pb-[6dvh]">
          <h1 className="sr-only max-md:hidden">Astra</h1>
          <div className="mb-3 flex items-center gap-4" aria-hidden>
            <SoundWave />
            <Logo className="size-13 rounded-2xl shadow-card" />
            <SoundWave mirrored />
          </div>
          <HomeStart
            lessons={lessons.map(({ id, title, duration }) => ({
              id,
              title,
              duration,
            }))}
          />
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
