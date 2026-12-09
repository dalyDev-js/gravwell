/** Wrap a state change in a View Transition when the browser supports it. */
export function viewTransition(update: () => void | Promise<void>) {
  const d = document as Document & { startViewTransition?: (cb: () => void | Promise<void>) => unknown }
  if (!d.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    void update()
    return
  }
  d.startViewTransition(update)
}
