import { readLocal, watchLocal, writeLocal } from '@/lib/storage'

// The `sidebar-collapsed` Tailwind variant in styles/theme.css matches this attribute.
const ATTRIBUTE = 'data-sidebar-collapsed'
const STORAGE_KEY = 'astra.sidebar'
const COLLAPSED = 'collapsed'

/** Runs in `<head>` so a collapsed desktop sidebar never paints open. */
export const SIDEBAR_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})===${JSON.stringify(COLLAPSED)})document.documentElement.setAttribute(${JSON.stringify(ATTRIBUTE)},'')}catch(e){}`

export function isSidebarCollapsed(): boolean {
  return document.documentElement.hasAttribute(ATTRIBUTE)
}

export function setSidebarCollapsed(collapsed: boolean): void {
  document.documentElement.toggleAttribute(ATTRIBUTE, collapsed)
  writeLocal(STORAGE_KEY, collapsed ? COLLAPSED : null)
}

/** Applies the saved state now and whenever another tab changes it. */
export function syncSidebarCollapsed(): () => void {
  const apply = () => {
    document.documentElement.toggleAttribute(
      ATTRIBUTE,
      readLocal(STORAGE_KEY) === COLLAPSED,
    )
  }
  apply()
  return watchLocal(STORAGE_KEY, apply)
}
