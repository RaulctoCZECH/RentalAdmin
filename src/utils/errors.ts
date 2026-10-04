export function getErrorMessage(error: unknown, fallback = 'Neznámá chyba'): string {
  if (error instanceof Error && error.message.trim()) {
    try {
      const parsed = JSON.parse(error.message);
      if (Array.isArray(parsed) && parsed[0]?.message) {
        return parsed.map(p => p.message).join(', ');
      }
    } catch {
      // Not JSON, just return the string
    }
    return error.message;
  }
  return fallback;
}
