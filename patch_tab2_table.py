with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

# Fix table header Tab 2
tab2_header_old = """                    <tr>
                      <th className="py-2 px-3 align-middle">Datum úhrady</th>
                      <th className="py-2 px-3 align-middle">Způsob úhrady</th>
                      <th className="py-2 px-3 align-middle w-48 max-w-[200px]">Číslo dokladu / ID</th>
                      <th className="py-2 px-3 align-middle">Zařízení</th>
                      <th className="py-2 px-3 align-middle">Období</th>
                      <th className="py-2 px-3 text-right align-middle">Částka</th>
                      <th className="py-2 px-3 align-middle">Poznámka / Zpráva</th>
                      <th className="py-2 px-3 text-center align-middle w-24">Akce</th>
                    </tr>"""

tab2_header_new = """                    <tr>
                      <th className="py-2 px-3 align-middle">Datum úhrady</th>
                      <th className="py-2 px-3 align-middle">Způsob úhrady</th>
                      <th className="py-2 px-3 align-middle w-48 max-w-[200px]">Číslo dokladu / ID</th>
                      <th className="py-2 px-3 align-middle">Zařízení</th>
                      <th className="py-2 px-3 align-middle">Období</th>
                      <th className="py-2 px-3 text-right align-middle">Částka</th>
                      <th className="py-2 px-3 align-middle">Autor / Zadal</th>
                      <th className="py-2 px-3 align-middle">Poznámka / Zpráva</th>
                      <th className="py-2 px-3 text-center align-middle w-24">Akce</th>
                    </tr>"""

content = content.replace(tab2_header_old, tab2_header_new)

# Fix table row Tab 2
tab2_row_old = """                            <td className="py-2 px-3 text-right text-emerald-700 font-bold font-mono align-middle">
                              {formatCurrency(alloc.amount)}
                            </td>
                            <td className="py-2 px-3 font-sans text-slate-600 text-[11px] align-middle">
                              {alloc.note || tx?.message || '—'}
                            </td>
                            <td className="py-2 px-3 text-center align-middle">"""

tab2_row_new = """                            <td className="py-2 px-3 text-right text-emerald-700 font-bold font-mono align-middle">
                              {formatCurrency(alloc.amount)}
                            </td>
                            <td className="py-2 px-3 font-sans align-middle">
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
                            <td className="py-2 px-3 font-sans text-slate-600 text-[11px] align-middle">
                              {alloc.note || tx?.message || '—'}
                            </td>
                            <td className="py-2 px-3 text-center align-middle">"""

content = content.replace(tab2_row_old, tab2_row_new)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
