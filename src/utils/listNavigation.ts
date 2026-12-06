export function listReturnPath(state: unknown, fallback: '/customers' | '/devices'): string {
  const path = (state as { returnTo?: unknown } | null)?.returnTo;
  return typeof path === 'string' && (path === fallback || path.startsWith(fallback + '?')) ? path : fallback;
}
