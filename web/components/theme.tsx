"use client";

import { useEffect } from "react";

import { THEME_STORAGE_KEY as STORAGE_KEY } from "@/lib/theme-script";

type Variant = "dawn" | "moon";

function apply(variant: Variant) {
  document.documentElement.dataset.theme = variant;
}

export function ThemeToggle() {
  // Follow OS changes until the reader picks a variant themselves.
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (!localStorage.getItem(STORAGE_KEY)) {
        apply(media.matches ? "moon" : "dawn");
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const toggle = () => {
    const next: Variant = document.documentElement.dataset.theme === "moon" ? "dawn" : "moon";
    apply(next);
    localStorage.setItem(STORAGE_KEY, next);
  };

  // Both icons are rendered; CSS shows the right one, so server and client markup match.
  return (
    <button
      type="button"
      onClick={toggle}
      className="rounded-md p-1.5 text-subtle transition-colors hover:bg-overlay hover:text-text"
      aria-label="切换明暗主题"
      title="切换 Dawn / Moon"
    >
      <svg className="size-4 dark:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
      <svg className="hidden size-4 dark:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    </button>
  );
}
