export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'instant' : 'smooth'
}

/** The nearest element matching `selector`, starting from an event target. */
export function closestTarget<T extends Element = HTMLElement>(
  target: EventTarget | null,
  selector: string,
): T | null {
  return target instanceof Element ? target.closest<T>(selector) : null
}

/** Adds every listener until `signal` aborts. */
export function listen(
  target: EventTarget,
  listeners: Record<string, EventListener>,
  signal: AbortSignal,
): void {
  for (const [type, listener] of Object.entries(listeners)) {
    target.addEventListener(type, listener, { signal })
  }
}

/** A CSS `left` that keeps a centered tip `inset` px inside its container. */
export function insetLeft(left: string, inset: number): string {
  return `clamp(${inset}px, ${left}, 100% - ${inset}px)`
}

export function percent(fraction: number): string {
  return `${fraction * 100}%`
}
