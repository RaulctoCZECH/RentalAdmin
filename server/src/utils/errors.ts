export function getErrorMessage(error: unknown, fallback = 'Unknown error'): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

export function hasErrorCode(error: unknown, expectedCode: string): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && String(error.code) === expectedCode;
}
