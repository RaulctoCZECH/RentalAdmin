import re

with open('src/components/modals/CashPaymentModal.tsx', 'r') as f:
    content = f.read()

# Find the header of CASE B to add a toggle
old_case_b_header = """                {/* 3. CASE B: SELECTION OF SCHEDULES */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-800">
                      Vyberte předpisy k úhradě
                    </h3>
                  </div>"""

new_case_b_header = """                {/* 3. CASE B: SELECTION OF SCHEDULES */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-bold text-slate-800">
                      Vyberte předpisy k úhradě
                    </h3>
                    <button
                      type="button"
                      onClick={() => setIsDirectCredit(true)}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 px-3 py-1.5 rounded-md transition-colors"
                    >
                      Zadat jako vklad na kredit
                    </button>
                  </div>"""

content = content.replace(old_case_b_header, new_case_b_header)

# And in the direct credit mode, if they HAVE debt, let them switch back
old_direct_header = """                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                      <h3 className="text-sm font-bold text-slate-800 mb-4 border-b border-slate-200 pb-2">
                        Zadat mimořádnou zálohu / vklad na kredit klienta
                      </h3>"""

new_direct_header = """                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                      <div className="flex items-center justify-between mb-4 border-b border-slate-200 pb-2">
                        <h3 className="text-sm font-bold text-slate-800">
                          Zadat mimořádnou zálohu / vklad na kredit klienta
                        </h3>
                        {!isCustomerFullySettled && (
                          <button
                            type="button"
                            onClick={() => setIsDirectCredit(false)}
                            className="text-xs font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 px-3 py-1.5 rounded-md transition-colors"
                          >
                            Zpět na úhradu předpisů
                          </button>
                        )}
                      </div>"""

content = content.replace(old_direct_header, new_direct_header)

with open('src/components/modals/CashPaymentModal.tsx', 'w') as f:
    f.write(content)
