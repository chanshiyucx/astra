import type { Metadata, Viewport } from 'next'
import { ThemeProvider } from 'next-themes'
import { JetBrains_Mono, Merriweather } from 'next/font/google'
import { Suspense } from 'react'
import { AccessGate } from '@/components/shell/access-gate'
import { CatalogProvider } from '@/components/shell/catalog'
import { LessonListSkeleton } from '@/components/shell/lesson-list-skeleton'
import { LessonNav } from '@/components/shell/lesson-nav'
import { Logo } from '@/components/shell/logo'
import {
  CloseSidebar,
  CollapseSidebar,
  ExpandSidebar,
  NavProvider,
  Sidebar,
} from '@/components/shell/nav'
import { ProgressHydration } from '@/components/shell/progress-hydration'
import { ProgressSync } from '@/components/shell/progress-sync'
import { StatsEntry } from '@/components/shell/stats-entry'
import { ThemeToggle } from '@/components/shell/theme-toggle'
import { TouchGestures } from '@/components/shell/touch-gestures'
import { StatsSync } from '@/components/stats/stats-sync'
import { env } from '@/env'
import { cn } from '@/lib/cn'
import { getLessonItems } from '@/lib/content'
import { SIDEBAR_SCRIPT } from '@/lib/sidebar'
import { SITE_DESCRIPTION, SITE_NAME } from '@/lib/site'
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
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
}

// Blocks pinch zoom where the browser honors it; iOS Safari ignores
// user-scalable=no, so TouchGestures covers it there.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        merriweather.variable,
        jetbrainsMono.variable,
        'h-full antialiased',
      )}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: SIDEBAR_SCRIPT }} />
      </head>
      <body className="h-full bg-base text-text">
        <ThemeProvider defaultTheme="system" enableSystem>
          <TouchGestures />
          <ProgressHydration />
          <AccessGate requiresToken={Boolean(env.FAVORITES_TOKEN)}>
            <Suspense fallback={null}>
              <ProgressSync />
            </Suspense>
            <StatsSync />
            <CatalogProvider lessons={getLessonItems()}>
              <NavProvider>
                <div className="flex h-dvh">
                  <Sidebar>
                    <SidebarHeader />
                    <Suspense fallback={<LessonListSkeleton />}>
                      <LessonNav />
                    </Suspense>
                    <StatsEntry />
                  </Sidebar>
                  <main className="relative flex min-w-0 flex-1 flex-col">
                    <ExpandSidebar />
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface transition-colors">
                      {children}
                    </div>
                  </main>
                </div>
              </NavProvider>
            </CatalogProvider>
          </AccessGate>
        </ThemeProvider>
      </body>
    </html>
  )
}

function SidebarHeader() {
  return (
    <div className="flex items-center gap-2.5 px-1">
      <Logo />
      <span className="flex-1 text-lg font-bold tracking-wide">
        {SITE_NAME}
      </span>
      <div className="flex items-center gap-0.5">
        <ThemeToggle className="max-md:hidden" />
        <CollapseSidebar />
        <CloseSidebar />
      </div>
    </div>
  )
}
