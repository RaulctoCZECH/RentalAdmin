import re

with open('src/components/modals/CashPaymentModal.tsx', 'r') as f:
    content = f.read()

# Fix the duplicate form fields:
old_form_fields = "{/* FORM FIELDS - ONLY SHOWN IF NOT FULLY SETTLED */}\n            {!isCustomerFullySettled && ("
new_form_fields = "{/* FORM FIELDS - ONLY SHOWN IF NOT FULLY SETTLED */}\n            {!isCustomerFullySettled && !isDirectCredit && ("
content = content.replace(old_form_fields, new_form_fields)

# Fix the footer:
old_footer = """            {/* Footer */}
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
              {isCustomerFullySettled ? (
                <div className="w-full flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Zavřít
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Zrušit
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || selectedScheduleIds.length === 0 || totalAmountToPay <= 0}
                    className="px-5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Banknote className="w-4 h-4" />
                    <span>Zaevidovat platbu & vystavit PPD</span>
                  </button>
                </>
              )}
            </div>"""

new_footer = """            {/* Footer */}
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {isCustomerFullySettled && !isDirectCredit ? 'Zavřít' : 'Zrušit'}
              </button>
              
              {(isDirectCredit || isCustomerFullySettled) ? (
                <button
                  type="submit"
                  disabled={isSubmitting || !directCreditAmount || parseFloat(directCreditAmount) <= 0}
                  className="px-5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Banknote className="w-4 h-4" />
                  <span>Zaevidovat vklad a vystavit PPD</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting || selectedScheduleIds.length === 0 || totalAmountToPay <= 0}
                  className="px-5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Banknote className="w-4 h-4" />
                  <span>Zaevidovat platbu & vystavit PPD</span>
                </button>
              )}
            </div>"""

content = content.replace(old_footer, new_footer)

with open('src/components/modals/CashPaymentModal.tsx', 'w') as f:
    f.write(content)
