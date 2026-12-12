import type { Metadata } from 'next'
import { ThemeProvider } from 'next-themes'
import { JetBrains_Mono, Merriweather } from 'next/font/google'
import { Suspense } from 'react'
import { FavoritesProvider } from '@/components/favorites/favorites-provider'
import { LessonList, LessonListSkeleton } from '@/components/shell/lesson-list'
import { Logo } from '@/components/shell/logo'
import { NavProvider, Sidebar } from '@/components/shell/nav'
import { ProgressHydration } from '@/components/shell/progress-hydration'
import { ThemeToggle } from '@/components/shell/theme-toggle'
import { cn } from '@/lib/cn'
import '@/styles/tailwindcss.css'

const merriweather = Merriweather({
  variable: '--font-merriweather',
  subsets: ['latin'],
  style: ['normal', 'italic'],
  display: 'swap',
})

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains-mono',
  subsets: ['latin'],
  display: 'swap',
})

export const metadata: Metadata = {
  title: { default: 'Astra', template: '%s · Astra' },
  description: '逐词高亮的英语听力跟读',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    // next-themes sets data-theme on <html> before hydration.
    <html
      lang="zh-CN"
      suppressHydrationWarning
      className={cn(
        merriweather.variable,
        jetbrainsMono.variable,
        'h-full antialiased',
      )}
    >
      <body className="h-full bg-base text-text">
        <ThemeProvider
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <ProgressHydration />
          <FavoritesProvider>
            <NavProvider>
              <div className="flex h-dvh">
                <Sidebar>
                  <div className="flex items-center gap-2.5 px-1">
                    <Logo />
                    <span className="flex-1 text-[17px] font-bold tracking-wide">
                      Astra
                    </span>
                    <ThemeToggle />
                  </div>
                  <Suspense fallback={<LessonListSkeleton />}>
                    <LessonList />
                  </Suspense>
                </Sidebar>
                <main className="flex min-w-0 flex-1 flex-col">
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface md:border-l md:border-highlight-med">
                    {children}
                  </div>
                </main>
              </div>
            </NavProvider>
          </FavoritesProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
