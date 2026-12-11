'use client'

import { MoonStarsRegular } from '@mingcute/react/core-regular/moon-stars'
import { SunRegular } from '@mingcute/react/core-regular/sun'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils/style'

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()

  // Both icons are rendered and CSS shows the right one, so server and client markup match.
  return (
    <button
      type="button"
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-[10px] text-subtle transition-colors hover:bg-overlay hover:text-text',
        className,
      )}
      aria-label="切换明暗主题"
      title="切换浅色 / 深色"
    >
      <MoonStarsRegular size={18} className="dark:hidden" aria-hidden />
      <SunRegular size={18} className="hidden dark:block" aria-hidden />
    </button>
  )
}
