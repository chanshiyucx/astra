"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function LessonLink({ href, children }: { href: string; children: React.ReactNode }) {
  const active = usePathname() === href;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors ${
        active ? "bg-overlay text-text" : "text-subtle hover:bg-highlight-low hover:text-text"
      }`}
    >
      {children}
    </Link>
  );
}
