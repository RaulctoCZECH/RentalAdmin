/// <reference types="vite/client" />
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };
  if (options.body) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    console.error(`[API] ${options.method || 'GET'} ${endpoint} failed:`, errorData);
    throw new Error(errorData.error || 'API request failed');
  }

  return response.json();
}

export const api = {
  get: (endpoint: string, options?: RequestInit) => fetchApi<any>(endpoint, { ...options, method: 'GET' }),
  post: (endpoint: string, data?: any, options?: RequestInit) => fetchApi<any>(endpoint, {
    ...options,
    method: 'POST',
    body: data ? JSON.stringify(data) : undefined,
  }),
};

export default fetchApi;
const parseNumericFields = (obj: any, fields: string[]) => {
  if (!obj) return obj;
  const result = { ...obj };
  for (const f of fields) {
    if (result[f] != null) result[f] = Number(result[f]);
  }
  return result;
};

const parseEquipment = (d: any) =>
  parseNumericFields(d, ['monthlyPrice', 'salePrice']);

const parseRental = (r: any) =>
  parseNumericFields(r, ['monthlyPrice', 'quantity', 'billingDayInMonth']);

const parseSchedule = (s: any) =>
  parseNumericFields(s, ['scheduledAmount', 'paidAmount', 'remainingAmount']);

const parseAllocation = (a: any) => ({
  ...parseNumericFields(a, ['amount']),
  allocatedAt: a.allocatedAt
    ? (typeof a.allocatedAt === 'string'
        ? a.allocatedAt.slice(0, 10)
        : new Date(a.allocatedAt).toISOString().slice(0, 10))
    : a.allocatedAt,
});

const parseTransaction = (t: any) => ({
  ...parseNumericFields(t, ['amount']),
  allocations: (t.allocations || []).map(parseAllocation),
});

export const apiClient = {
  equipment: {
    getAll: (params?: { includeArchived?: boolean; status?: string }) => {
      const qs = new URLSearchParams();
      if (params?.includeArchived) qs.set('includeArchived', 'true');
      if (params?.status) qs.set('status', params.status);
      const query = qs.toString() ? `?${qs.toString()}` : '';
      return fetchApi<any[]>(`/equipment${query}`).then(res => res.map(parseEquipment));
    },
    getById: (id: string) => fetchApi<any>(`/equipment/${id}`).then(parseEquipment),
    create: (data: { name: string; type: string; description?: string; monthlyPrice?: string | number }) =>
      fetchApi<any>('/equipment', { method: 'POST', body: JSON.stringify(data) }).then(parseEquipment),
    update: (id: string, data: any) =>
      fetchApi<any>(`/equipment/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseEquipment),
    sell: (id: string, data: { salePrice: string | number; soldToCustomerId?: string; soldAt?: string }) =>
      fetchApi<any>(`/equipment/${id}/sell`, { method: 'PATCH', body: JSON.stringify(data) }).then(parseEquipment),
    archive: (id: string, data?: { reason?: string }) =>
      fetchApi<any>(`/equipment/${id}/archive`, { method: 'PATCH', body: data ? JSON.stringify(data) : undefined }).then(parseEquipment),
    setStatus: (id: string, status: string) =>
      fetchApi<any>(`/equipment/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }).then(parseEquipment),
    delete: (id: string) => fetchApi<any>(`/equipment/${id}`, { method: 'DELETE' }),
  },

  customers: {
    getAll: (params?: { includeArchived?: boolean }) => {
      const qs = new URLSearchParams();
      if (params?.includeArchived) qs.set('includeArchived', 'true');
      const query = qs.toString() ? `?${qs.toString()}` : '';
      return fetchApi<any[]>(`/customers${query}`);
    },
    getById: (id: string) => fetchApi<any>(`/customers/${id}`),
    create: (data: any) => fetchApi<any>('/customers', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi<any>(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    archive: (id: string) => fetchApi<any>(`/customers/${id}/archive`, { method: 'PATCH' }),
    restore: (id: string) => fetchApi<any>(`/customers/${id}/restore`, { method: 'PATCH' }),
  },

  rentals: {
    getAll: () => fetchApi<any[]>('/rentals').then(res => res.map(parseRental)),
    getById: (id: string) => fetchApi<any>(`/rentals/${id}`).then(parseRental),
    getByCustomer: (customerId: string, status?: string) => {
      const qs = new URLSearchParams({ customerId });
      if (status) qs.set('status', status);
      return fetchApi<any[]>(`/rentals/by-customer?${qs.toString()}`).then(res => res.map(parseRental));
    },
    create: (data: {
      customerId: string;
      equipmentId?: string;
      quantity?: number;
      monthlyPrice: string;
      billingDayInMonth?: number;
      variableSymbol?: string;
      installationAddress?: string;
      startDate: string;
      endDate?: string;
      note?: string;
    }) =>
      fetchApi<{ rental: any; schedules: any[] }>('/rentals', { method: 'POST', body: JSON.stringify(data) })
        .then(r => ({ rental: parseRental(r.rental), schedules: (r.schedules || []).map(parseSchedule) })),
    update: (id: string, data: any) =>
      fetchApi<any>(`/rentals/${id}`, { method: 'PATCH', body: JSON.stringify(data) }).then(parseRental),
    returnRental: (id: string, returnedAt?: string) =>
      fetchApi<any>(`/rentals/${id}/return`, { method: 'PATCH', body: JSON.stringify({ returnedAt }) }).then(parseRental),
    getSchedules: (rentalId: string) =>
      fetchApi<any[]>(`/rentals/${rentalId}/schedules`).then(res => res.map(parseSchedule)),
  },

  finance: {
    getTransactions: () => fetchApi<any[]>('/finance/transactions').then(res => res.map(parseTransaction)),
    getSchedules: () => fetchApi<any[]>('/finance/schedules').then(res => res.map(parseSchedule)),
    getAllocations: () => fetchApi<any[]>('/finance/allocations').then(res => res.map(parseAllocation)),
    getPeriodSummary: (period: string) => fetchApi<any>(`/finance/period-summary/${period}`),

    createTransaction: (data: any) =>
      fetchApi<any>('/finance/transactions', { method: 'POST', body: JSON.stringify(data) }).then(parseTransaction),
    updateTransaction: (id: string, data: any) =>
      fetchApi<any>(`/finance/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseTransaction),

    createSchedules: (schedules: any[]) =>
      fetchApi<any[]>('/finance/schedules', { method: 'POST', body: JSON.stringify(schedules) })
        .then(res => res.map(parseSchedule)),
    updateSchedule: (id: string, data: any) =>
      fetchApi<any>(`/finance/schedules/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseSchedule),

    pairPayment: (id: string, payload: any) => fetchApi<any>(`/finance/payments/${id}/pair`, { method: 'POST', body: JSON.stringify(payload) }),
    createAllocations: (allocations: any[]) =>
      fetchApi<any[]>('/finance/allocations', { method: 'POST', body: JSON.stringify(allocations) }),
    deleteAllocation: (id: string) =>
      fetchApi<any>(`/finance/allocations/${id}`, { method: 'DELETE' }),
    deleteTransaction: (id: string) =>
      fetchApi<any>(`/finance/transactions/${id}`, { method: 'DELETE' }),
  },

  documents: {
    getAll: (params?: { customerId?: string; rentalId?: string; documentType?: string }) => {
      const qs = new URLSearchParams();
      if (params?.customerId) qs.set('customerId', params.customerId);
      if (params?.rentalId) qs.set('rentalId', params.rentalId);
      if (params?.documentType) qs.set('documentType', params.documentType);
      const query = qs.toString() ? `?${qs.toString()}` : '';
      return fetchApi<any[]>(`/documents${query}`);
    },
    getByCustomer: (customerId: string) =>
      fetchApi<any[]>(`/documents/by-customer/${encodeURIComponent(customerId)}`),
    getByRental: (rentalId: string) =>
      fetchApi<any[]>(`/documents/by-rental/${encodeURIComponent(rentalId)}`),
    create: (data: {
      customerId: string;
      rentalId?: string | null;
      fileName: string;
      fileUrl: string;
      fileSizeBytes?: number;
      mimeType?: string;
      documentType?: string;
      description?: string;
    }) =>
      fetchApi<any>('/documents', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: { documentType?: string; description?: string; fileName?: string }) =>
      fetchApi<any>(`/documents/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi<any>(`/documents/${id}`, { method: 'DELETE' }),
  },
};


