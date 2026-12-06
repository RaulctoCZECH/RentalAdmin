export function listReturnPath(state: unknown, fallback: '/customers' | '/devices'): string {
  const navState = state as { recordOrigin?: unknown; returnTo?: unknown } | null;
  const raw = typeof navState?.returnTo === 'string'
    ? navState.returnTo
    : typeof navState?.recordOrigin === 'string'
      ? navState.recordOrigin
      : '';
  return raw === fallback || raw.startsWith(fallback + '?') ? raw : fallback;
}
