import type { FastifyRequest } from 'fastify';

// Customer, payment and allocation IDs have historical text formats.
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function isRecordUuid(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value);
}

export function validateRecordIds(request: FastifyRequest) {
  const route = request.routeOptions.url;
  if (!route) return true;
  const params = request.params as Record<string, unknown>;
  if (/^\/api\/(?:documents|rentals)(?:\/|$)/.test(route) ||
      /^\/api\/finance\/schedules\//.test(route)) {
    if (params.id !== undefined && !isRecordUuid(params.id)) return false;
  }
  if (/^\/api\/customers\/:id\/accounts\/:accId$/.test(route) &&
      params.accId !== 'legacy-primary' && !isRecordUuid(params.accId)) return false;
  if (route === '/api/documents/by-rental/:rentalId' && !isRecordUuid(params.rentalId)) return false;
  if (route === '/api/documents/' || route === '/api/documents') {
    const query = request.query as { rentalId?: string };
    if (query.rentalId !== undefined && (typeof query.rentalId !== 'string' ||
      (query.rentalId.trim() && !isRecordUuid(query.rentalId.trim())))) return false;
    const body = request.body as { rentalId?: unknown } | undefined;
    if (body?.rentalId != null && body.rentalId !== '' && !isRecordUuid(body.rentalId)) return false;
  }
  if (/^\/api\/(?:equipment|devices)\/:id(?:\/|$)/.test(route)) {
    const body = request.body as { rentalId?: unknown; rental?: { id?: unknown } } | undefined;
    if (body?.rentalId != null && !isRecordUuid(body.rentalId)) return false;
    if (body?.rental != null && !isRecordUuid(body.rental.id)) return false;
  }
  return true;
}
