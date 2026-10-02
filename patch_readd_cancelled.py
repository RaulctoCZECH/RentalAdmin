import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

old_accordion = """                      {isPaid && expandedScheduleIds.has(sch.id) && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="px-8 py-3 font-sans">
                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-2">Vazba na bankovní transakci / doklad</div>
                            {scheduleAllocations.length === 0 ? (
                              <div className="text-xs text-slate-500">Detail transakce není k historickému předpisu dostupný.</div>
                            ) : scheduleAllocations.map((allocation) => {
                              const transaction = transactions.find((item) => item.id === allocation.bankTransactionId);
                              return <div key={allocation.id} className="grid grid-cols-3 gap-4 w-full p-3 bg-white border border-slate-200 rounded text-xs">
                                <div><span className="block text-[9px] uppercase text-slate-500">Datum</span><strong className="font-mono">{formatDate(transaction?.date || allocation.allocatedAt)}</strong></div>
                                <div><span className="block text-[9px] uppercase text-slate-500">Částka</span><strong className="font-mono text-emerald-700">{formatCurrency(allocation.amount)}</strong></div>
                                <div><span className="block text-[9px] uppercase text-slate-500">ID dokladu</span><strong className="font-mono">{allocation.receiptNumber || allocation.bankTransactionId}</strong></div>
                              </div>;
                            })}
                          </td>
                        </tr>
                      )}"""

new_accordion = """                      {isPaid && expandedScheduleIds.has(sch.id) && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="px-8 py-3 font-sans">
                            {sch.status === 'cancelled' ? (
                              <div className="w-full bg-white border border-rose-200 rounded text-xs overflow-hidden">
                                <div className="px-3 py-2 bg-rose-50 border-b border-rose-200 flex items-center gap-2">
                                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                                  <strong className="text-rose-800 uppercase tracking-wider text-[10px]">Odpis / Storno pohledávky</strong>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-3">
                                  <div className="sm:col-span-1">
                                    <span className="block text-[9px] uppercase text-slate-500">Důvod odpisu</span>
                                    <strong className="text-slate-800 italic">{sch.note || 'Nespecifikováno'}</strong>
                                  </div>
                                  <div>
                                    <span className="block text-[9px] uppercase text-slate-500">Odepsal / Schválil</span>
                                    <strong className="font-mono text-slate-700">{sch.cancelledBy || 'Neznámý uživatel'}</strong>
                                  </div>
                                  <div>
                                    <span className="block text-[9px] uppercase text-slate-500">Datum a čas odpisu</span>
                                    <strong className="font-mono text-slate-700">{sch.cancelledAt ? new Date(sch.cancelledAt).toLocaleString('cs-CZ') : '—'}</strong>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-2">Vazba na bankovní transakci / doklad</div>
                                {scheduleAllocations.length === 0 ? (
                                  <div className="text-xs text-slate-500">Detail transakce není k historickému předpisu dostupný.</div>
                                ) : scheduleAllocations.map((allocation) => {
                                  const transaction = transactions.find((item) => item.id === allocation.bankTransactionId);
                                  return <div key={allocation.id} className="grid grid-cols-3 gap-4 w-full p-3 bg-white border border-slate-200 rounded text-xs">
                                    <div><span className="block text-[9px] uppercase text-slate-500">Datum</span><strong className="font-mono">{formatDate(transaction?.date || allocation.allocatedAt)}</strong></div>
                                    <div><span className="block text-[9px] uppercase text-slate-500">Částka</span><strong className="font-mono text-emerald-700">{formatCurrency(allocation.amount)}</strong></div>
                                    <div><span className="block text-[9px] uppercase text-slate-500">ID dokladu</span><strong className="font-mono" title={allocation.bankTransactionId}>{allocation.receiptNumber || (allocation.bankTransactionId.length > 20 ? allocation.bankTransactionId.slice(0, 15) + '...' : allocation.bankTransactionId)}</strong></div>
                                  </div>;
                                })}
                              </>
                            )}
                          </td>
                        </tr>
                      )}"""

content = content.replace(old_accordion, new_accordion)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
