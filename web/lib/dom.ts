export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function canHover(): boolean {
  return window.matchMedia('(hover: hover)').matches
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

type ListenerMap<M> = { [K in keyof M]?: (event: M[K]) => void }
type ListenOptions = Omit<AddEventListenerOptions, 'signal'>

/** Adds every listener until `signal` aborts. */
export function listen(
  target: Window,
  listeners: ListenerMap<WindowEventMap>,
  signal: AbortSignal,
  options?: ListenOptions,
): void
export function listen(
  target: Document,
  listeners: ListenerMap<DocumentEventMap>,
  signal: AbortSignal,
  options?: ListenOptions,
): void
export function listen(
  target: HTMLMediaElement,
  listeners: ListenerMap<HTMLMediaElementEventMap>,
  signal: AbortSignal,
  options?: ListenOptions,
): void
export function listen(
  target: HTMLElement,
  listeners: ListenerMap<HTMLElementEventMap>,
  signal: AbortSignal,
  options?: ListenOptions,
): void
export function listen(
  target: MediaQueryList,
  listeners: ListenerMap<MediaQueryListEventMap>,
  signal: AbortSignal,
  options?: ListenOptions,
): void
export function listen(
  target: EventTarget,
  listeners: Record<string, EventListener | undefined>,
  signal: AbortSignal,
  options?: ListenOptions,
): void
export function listen(
  target: EventTarget,
  listeners: Record<string, ((event: never) => void) | undefined>,
  signal: AbortSignal,
  options?: ListenOptions,
): void {
  const opts = options ? { ...options, signal } : { signal }
  for (const [type, listener] of Object.entries(listeners)) {
    if (listener) target.addEventListener(type, listener as EventListener, opts)
  }
}

/** A CSS `left` that keeps a centered tip `inset` px inside its container. */
export function insetLeft(left: string, inset: number): string {
  return `clamp(${inset}px, ${left}, 100% - ${inset}px)`
}

export function percent(fraction: number): string {
  return `${fraction * 100}%`
}
