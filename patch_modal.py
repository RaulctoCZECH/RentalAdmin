with open('src/components/modals/ScheduleDetailModal.tsx', 'r') as f:
    content = f.read()

# Replace UUID
content = content.replace(
    "{schedule.invoiceNumber || schedule.id} • VS: {schedule.vs}",
    "{schedule.invoiceNumber || `FV-${schedule.period.replace('-', '')}-${device?.vs ? device.vs.slice(-4) : '0000'}`} • VS: {schedule.vs}"
)

# Add state for write-off modal
content = content.replace(
    "const [stornoAlloc, setStornoAlloc] = useState<PaymentAllocation | null>(null);",
    "const [stornoAlloc, setStornoAlloc] = useState<PaymentAllocation | null>(null);\n  const [isWriteOffModalOpen, setIsWriteOffModalOpen] = useState(false);\n  const [writeOffReason, setWriteOffReason] = useState('');"
)

# Replace the button
button_old = """              {schedule.status !== 'paid' && schedule.remainingAmount > 0 && (
                <button
                  onClick={handleMarkAsPaid}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Ručně označit jako uhrazeno</span>
                </button>
              )}"""

button_new = """              {schedule.status !== 'paid' && schedule.status !== 'cancelled' && schedule.remainingAmount > 0 && (
                <button
                  onClick={() => setIsWriteOffModalOpen(true)}
                  className="px-4 py-2 text-xs font-semibold text-rose-700 bg-white border border-rose-300 rounded hover:bg-rose-50 transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Odpis / Storno pohledávky</span>
                </button>
              )}"""

content = content.replace(button_old, button_new)

# Add write-off modal logic and table fixes
content = content.replace("manualMarkSchedulePaid", "manualMarkSchedulePaid, writeOffSchedule")
content = content.replace("const handleMarkAsPaid = () => {\n    manualMarkSchedulePaid(schedule.id);\n  };", "")

writeoff_modal = """
      {isWriteOffModalOpen && (
        <div className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-full bg-rose-100 text-rose-700 shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="space-y-1 w-full">
                  <h3 className="text-base font-bold text-slate-900">
                    Odpis / Storno pohledávky
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Opravdu chcete odepsat tuto pohledávku ve výši <strong className="text-rose-700 font-bold">{formatCurrency(schedule.remainingAmount)}</strong>?
                  </p>
                  <div className="mt-4">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Důvod odpisu (povinné)</label>
                    <input
                      type="text"
                      required
                      value={writeOffReason}
                      onChange={(e) => setWriteOffReason(e.target.value)}
                      placeholder="např. Neoprávněný předpis, Prominutí nájmu..."
                      className="w-full px-3 py-2 border border-slate-300 rounded font-sans text-xs focus:border-rose-500 focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 bg-slate-100 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsWriteOffModalOpen(false);
                  setWriteOffReason('');
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
              >
                Zrušit
              </button>
              <button
                type="button"
                disabled={!writeOffReason.trim()}
                onClick={() => {
                  writeOffSchedule(schedule.id, writeOffReason.trim());
                  setIsWriteOffModalOpen(false);
                  setWriteOffReason('');
                }}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Potvrdit odpis</span>
              </button>
            </div>
          </div>
        </div>
      )}
"""

content = content.replace("{stornoAlloc && (", writeoff_modal + "\n      {stornoAlloc && (")

with open('src/components/modals/ScheduleDetailModal.tsx', 'w') as f:
    f.write(content)
