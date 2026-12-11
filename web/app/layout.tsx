import type { Metadata } from "next";
import { JetBrains_Mono, Merriweather } from "next/font/google";
import { Suspense } from "react";

import { LessonList, LessonListSkeleton } from "@/components/lesson-list";
import { ThemeToggle } from "@/components/theme";
import { themeScript } from "@/lib/theme-script";
import "@/styles/tailwindcss.css";

const merriweather = Merriweather({
  variable: "--font-merriweather",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "跟读", template: "%s · 跟读" },
  description: "逐词高亮的英语听力跟读",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme is set by themeScript before hydration.
    <html lang="zh-CN" suppressHydrationWarning className={`${merriweather.variable} ${jetbrainsMono.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex h-full flex-col bg-base text-text md:flex-row">
        <aside className="flex max-h-56 shrink-0 flex-col border-b border-highlight-med bg-surface md:max-h-none md:w-72 md:border-r md:border-b-0">
          <header className="flex items-center justify-between px-4 py-3">
            <span className="text-sm font-semibold tracking-wide text-subtle">课程</span>
            <ThemeToggle />
          </header>
          <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" aria-label="课程列表">
            <Suspense fallback={<LessonListSkeleton />}>
              <LessonList />
            </Suspense>
          </nav>
        </aside>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
