export function getErrorMessage(error: unknown, fallback = 'Neznámá chyba'): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}
