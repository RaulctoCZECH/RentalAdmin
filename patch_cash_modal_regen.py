import re

with open('src/components/modals/CashPaymentModal.tsx', 'r') as f:
    content = f.read()

old_receipt = """                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                              Číslo dokladu (PPD)
                            </label>
                            <input"""

new_receipt = """                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="text-xs font-semibold text-slate-600">
                                Číslo dokladu (PPD)
                              </label>
                              <button
                                type="button"
                                onClick={generateNewReceiptNumber}
                                className="text-[11px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5 cursor-pointer"
                              >
                                <Hash className="w-3 h-3" /> Přečíslovat
                              </button>
                            </div>
                            <input"""

content = content.replace(old_receipt, new_receipt)

with open('src/components/modals/CashPaymentModal.tsx', 'w') as f:
    f.write(content)
