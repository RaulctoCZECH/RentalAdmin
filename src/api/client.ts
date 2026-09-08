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
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    console.error(`[API] ${options.method || 'GET'} ${endpoint} failed:`, errorData);
    throw new Error(errorData.error || 'API request failed');
  }

  return response.json();
}

const parseDevice = (d: any) => ({
  ...d,
  monthlyPrice: d.monthlyPrice != null ? Number(d.monthlyPrice) : d.monthlyPrice,
  monthlyRent: d.monthlyRent != null ? Number(d.monthlyRent) : d.monthlyRent,
  paymentDay: d.paymentDay != null ? Number(d.paymentDay) : d.paymentDay,
  dueDay: d.dueDay != null ? Number(d.dueDay) : d.dueDay
});

const parseSchedule = (s: any) => ({
  ...s,
  scheduledAmount: s.scheduledAmount != null ? Number(s.scheduledAmount) : s.scheduledAmount,
  paidAmount: s.paidAmount != null ? Number(s.paidAmount) : s.paidAmount,
  remainingAmount: s.remainingAmount != null ? Number(s.remainingAmount) : s.remainingAmount,
});

const parseAllocation = (a: any) => ({
  ...a,
  amount: a.amount != null ? Number(a.amount) : a.amount,
  allocatedAt: a.allocatedAt
    ? (typeof a.allocatedAt === 'string' ? a.allocatedAt.slice(0, 10) : new Date(a.allocatedAt).toISOString().slice(0, 10))
    : a.allocatedAt,
});

const parseTransaction = (t: any) => ({
  ...t,
  amount: t.amount != null ? Number(t.amount) : t.amount,
  allocations: (t.allocations || []).map(parseAllocation),
});

export const apiClient = {
  equipment: {
    getAll: () => fetchApi<any[]>('/equipment').then(res => res.map(parseDevice)),
    getById: (id: string) => fetchApi<any>(`/equipment/${id}`).then(parseDevice),
    create: (data: any) => fetchApi<any>('/equipment', { method: 'POST', body: JSON.stringify(data) }).then(parseDevice),
    update: (id: string, data: any) => fetchApi<any>(`/equipment/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseDevice),
    delete: (id: string) => fetchApi<any>(`/equipment/${id}`, { method: 'DELETE' }),
    archive: (id: string, data: { archiveReason?: string; soldPrice?: string | number }) =>
      fetchApi<any>(`/equipment/${id}/archive`, { method: 'POST', body: JSON.stringify(data) }).then(parseDevice),
  },
  customers: {
    getAll: () => fetchApi<any[]>('/customers'),
    getById: (id: string) => fetchApi<any>(`/customers/${id}`),
    create: (data: any) => fetchApi<any>('/customers', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi<any>(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi<any>(`/customers/${id}`, { method: 'DELETE' }),
  },
  rentals: {
    getAll: () => fetchApi<any[]>('/rentals').then(res => res.map(parseDevice)),
    create: (data: {
      deviceId: string;
      customerId: string;
      rentStartDate: string;
      monthlyRent: string;
      vs: string;
      dueDay?: number;
      location?: string;
      endDate?: string;
      schedules?: any[];
    }) => fetchApi<{ device: any; schedules: any[] }>('/rentals', { method: 'POST', body: JSON.stringify(data) })
      .then(r => ({ device: parseDevice(r.device), schedules: (r.schedules || []).map(parseSchedule) })),
    returnDevice: (id: string) => fetchApi<any>(`/rentals/${id}/return`, { method: 'PUT' }).then(parseDevice),
  },
  finance: {
    getTransactions: () => fetchApi<any[]>('/finance/transactions').then(res => res.map(parseTransaction)),
    getSchedules: () => fetchApi<any[]>('/finance/schedules').then(res => res.map(parseSchedule)),
    getAllocations: () => fetchApi<any[]>('/finance/allocations').then(res => res.map(parseAllocation)),
    getAll: () => fetchApi<any[]>('/finance/allocations').then(res => res.map(parseAllocation)),

    createTransaction: (data: any) =>
      fetchApi<any>('/finance/transactions', { method: 'POST', body: JSON.stringify(data) }).then(parseTransaction),
    updateTransaction: (id: string, data: any) =>
      fetchApi<any>(`/finance/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseTransaction),

    createSchedules: (schedules: any[]) =>
      fetchApi<any[]>('/finance/schedules', { method: 'POST', body: JSON.stringify(schedules) })
        .then(res => res.map(parseSchedule)),
    updateSchedule: (id: string, data: any) =>
      fetchApi<any>(`/finance/schedules/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseSchedule),

    createAllocations: (allocations: any[]) =>
      fetchApi<any[]>('/finance/allocations', { method: 'POST', body: JSON.stringify(allocations) }),
    deleteAllocation: (id: string) =>
      fetchApi<any>(`/finance/allocations/${id}`, { method: 'DELETE' }),
    deleteTransaction: (id: string) =>
      fetchApi<any>(`/finance/transactions/${id}`, { method: 'DELETE' }),
  },
  documents: {
    getAll: (params?: { customerId?: string; deviceId?: string }) => {
      const qs = new URLSearchParams();
      if (params?.customerId) qs.set('customerId', params.customerId);
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      const query = qs.toString() ? `?${qs.toString()}` : '';
      return fetchApi<any[]>(`/documents${query}`);
    },
    create: (data: { customerId: string; deviceId?: string | null; fileName: string; fileUrl: string; documentType?: string }) =>
      fetchApi<any>('/documents', { method: 'POST', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi<any>(`/documents/${id}`, { method: 'DELETE' }),
  },
};

