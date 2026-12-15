// The `immersive` Tailwind variant in styles/theme.css matches this attribute.
// Not saved: a reload never opens on a page with no controls.
const ATTRIBUTE = 'data-immersive'

const listeners = new Set<() => void>()

export function isImmersive(): boolean {
  return document.documentElement.hasAttribute(ATTRIBUTE)
}

export function setImmersive(on: boolean): void {
  if (on === isImmersive()) return
  document.documentElement.toggleAttribute(ATTRIBUTE, on)
  for (const listener of [...listeners]) listener()
}

/** For useSyncExternalStore. */
export function subscribeImmersive(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
