with open('src/components/modals/ScheduleDetailModal.tsx', 'r') as f:
    content = f.read()

# Fix table header
table_header_old = """                      <tr>
                        <th className="p-2.5">Datum úhrady</th>
                        <th className="p-2.5">Způsob / Doklad</th>
                        <th className="p-2.5 text-right">Částka</th>
                        <th className="p-2.5">Poznámka</th>
                        <th className="p-2.5 text-center w-20">Akce</th>
                      </tr>"""

table_header_new = """                      <tr>
                        <th className="p-2.5 w-24">Datum úhrady</th>
                        <th className="p-2.5 w-40">Způsob / Doklad</th>
                        <th className="p-2.5 text-right w-24">Částka</th>
                        <th className="p-2.5 w-32">Autor / Zadal</th>
                        <th className="p-2.5">Poznámka</th>
                        <th className="p-2.5 text-center w-20">Akce</th>
                      </tr>"""

content = content.replace(table_header_old, table_header_new)

from copy import copy

# Fix table row
table_row_old = """                            <td className="p-2.5">{formatDate(alloc.allocatedAt)}</td>
                            <td className="p-2.5 font-sans">
                              {isManual ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 bg-blue-100/90 border border-blue-200 px-2 py-0.5 rounded">
                                  <Check className="w-3 h-3 text-blue-700" />
                                  <span>Ruční vyrovnání / Zápočet</span>
                                </span>
                              ) : isCash ? (
                                <button
                                  type="button"
                                  onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100/70 hover:bg-emerald-200 border border-emerald-300 px-2 py-0.5 rounded font-mono cursor-pointer transition-colors"
                                  title="Zobrazit a vytisknout pokladní doklad"
                                >
                                  <Banknote className="w-3 h-3 text-emerald-700" />
                                  <span>{alloc.receiptNumber || 'PPD'}</span>
                                  <Printer className="w-2.5 h-2.5 text-emerald-600 ml-0.5 opacity-70" />
                                </button>
                              ) : (
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                    className="font-semibold text-blue-700 hover:text-blue-900 hover:underline font-mono text-left inline-flex items-center gap-1 cursor-pointer"
                                    title="Zobrazit Potvrzení o bezhotovostní úhradě"
                                  >
                                    <span>{alloc.bankTransactionId}</span>
                                    <Printer className="w-2.5 h-2.5 text-blue-500 opacity-70" />
                                  </button>
                                  {tx && <div className="text-[10px] text-slate-500 font-mono">{tx.counterAccount}</div>}
                                </div>
                              )}
                            </td>
                            <td className="p-2.5 text-right font-bold text-emerald-700">{formatCurrency(alloc.amount)}</td>
                            <td className="p-2.5 text-slate-600 font-sans text-[11px]">{alloc.note || '—'}</td>
"""

table_row_new = """                            <td className="p-2.5 align-middle">{formatDate(alloc.allocatedAt)}</td>
                            <td className="p-2.5 font-sans align-middle">
                              {isManual ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 bg-blue-100/90 border border-blue-200 px-2 py-0.5 rounded">
                                  <Check className="w-3 h-3 text-blue-700" />
                                  <span>Ruční vyrovnání / Zápočet</span>
                                </span>
                              ) : isCash ? (
                                <button
                                  type="button"
                                  onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100/70 hover:bg-emerald-200 border border-emerald-300 px-2 py-0.5 rounded font-mono cursor-pointer transition-colors"
                                  title="Zobrazit a vytisknout pokladní doklad"
                                >
                                  <Banknote className="w-3 h-3 text-emerald-700" />
                                  <span>{alloc.receiptNumber || 'PPD'}</span>
                                  <Printer className="w-2.5 h-2.5 text-emerald-600 ml-0.5 opacity-70" />
                                </button>
                              ) : (() => {
                                const rawDocNumber = alloc.bankTransactionId || '—';
                                const isLongHash = rawDocNumber.length > 20 && !rawDocNumber.includes(' ');
                                const shortDocNumber = isLongHash ? `${rawDocNumber.substring(0, 12)}…` : rawDocNumber;
                                
                                return (
                                <div className="flex flex-col gap-0.5 group/copy relative">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                      className="font-semibold text-blue-700 hover:text-blue-900 hover:underline font-mono text-left inline-flex items-center gap-1 cursor-pointer"
                                      title={rawDocNumber}
                                    >
                                      <span>{shortDocNumber}</span>
                                      <Printer className="w-2.5 h-2.5 text-blue-500 opacity-70" />
                                    </button>
                                  </div>
                                  {tx && <div className="text-[10px] text-slate-500 font-mono">{tx.counterAccount}</div>}
                                </div>
                                );
                              })()}
                            </td>
                            <td className="p-2.5 text-right font-bold text-emerald-700 align-middle">{formatCurrency(alloc.amount)}</td>
                            <td className="p-2.5 font-sans align-middle">
                              {isCash ? (
                                <span className="text-[10px] text-slate-600 truncate max-w-[120px] block" title={tx?.cashierName || 'Neznámý uživatel'}>
                                  {tx?.cashierName || 'Neznámý'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-sm">
                                  Bankovní import (GPC)
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 text-slate-600 font-sans text-[11px] align-middle">{alloc.note || '—'}</td>
"""

content = content.replace(table_row_old, table_row_new)

with open('src/components/modals/ScheduleDetailModal.tsx', 'w') as f:
    f.write(content)
