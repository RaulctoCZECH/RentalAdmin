import re

with open('src/components/modals/CashPaymentModal.tsx', 'r') as f:
    content = f.read()

old_case_a = """                {/* 2. CASE A: ZERO DEBT EMPTY STATE */}
                {isCustomerFullySettled ? (
                  <div className="p-8 text-center bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-3 my-2">
                    <div className="w-12 h-12 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto shadow-xs">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div className="space-y-1 max-w-md mx-auto">
                      <h4 className="text-sm font-bold text-emerald-950">
                        Všechny předpisy nájemného jsou vyrovnány
                      </h4>
                      <p className="text-xs text-emerald-800 leading-relaxed">
                        U tohoto zákazníka není nic k úhradě. Všechny předpisy nájemného jsou řádně vyrovnány.
                      </p>
                    </div>
                    <div className="pt-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-emerald-300 text-emerald-800 rounded-full text-xs font-semibold font-mono shadow-2xs">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        Aktuální dlužná částka: 0 Kč
                      </span>
                    </div>
                  </div>
                ) : ("""

new_case_a = """                {/* 2. CASE A: ZERO DEBT EMPTY STATE */}
                {isCustomerFullySettled || isDirectCredit ? (
                  <div className="space-y-4">
                    {isCustomerFullySettled && !isDirectCredit && (
                      <div className="p-6 text-center bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-3 mb-4">
                        <div className="w-10 h-10 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto shadow-xs">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <div className="space-y-1 max-w-md mx-auto">
                          <h4 className="text-sm font-bold text-emerald-950">
                            Zákazník nemá žádný nedoplatek
                          </h4>
                          <p className="text-xs text-emerald-800 leading-relaxed">
                            Můžete však vložit hotovost jako mimořádnou zálohu na kredit.
                          </p>
                        </div>
                      </div>
                    )}
                    
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                      <h3 className="text-sm font-bold text-slate-800 mb-4 border-b border-slate-200 pb-2">
                        Zadat mimořádnou zálohu / vklad na kredit klienta
                      </h3>
                      
                      <div className="space-y-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                            Částka k vložení (Kč) <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="0.01"
                            required
                            value={directCreditAmount}
                            onChange={(e) => setDirectCreditAmount(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-xs font-mono font-bold text-slate-800"
                            placeholder="Např. 5000"
                          />
                        </div>
                        
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                              Datum platby
                            </label>
                            <input
                              type="date"
                              required
                              value={paymentDate}
                              onChange={(e) => setPaymentDate(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                              Číslo dokladu (PPD)
                            </label>
                            <input
                              type="text"
                              required
                              value={receiptNumber}
                              onChange={(e) => setReceiptNumber(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-xs font-mono"
                            />
                          </div>
                        </div>
                        
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                            Účel platby / Poznámka
                          </label>
                          <input
                            type="text"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Např. Kauce, Předplatné na další období..."
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-xs"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : ("""

content = content.replace(old_case_a, new_case_a)

with open('src/components/modals/CashPaymentModal.tsx', 'w') as f:
    f.write(content)
