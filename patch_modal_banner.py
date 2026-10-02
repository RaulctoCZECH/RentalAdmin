import re

with open('src/components/modals/ScheduleDetailModal.tsx', 'r') as f:
    content = f.read()

old_banner = """            {/* Status & Financial Summary Banner */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-4">"""

new_banner = """            {schedule.status === 'cancelled' && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-full bg-rose-100 text-rose-700">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-rose-900">Pohledávka byla odepsána / stornována</h4>
                    <p className="text-xs text-rose-700 mt-0.5">
                      <span className="font-semibold">Důvod:</span> {schedule.note || 'Nespecifikováno'}
                    </p>
                  </div>
                </div>
                <div className="text-right text-xs text-rose-800">
                  <div className="font-semibold">Odepsal: <span className="font-mono">{schedule.cancelledBy || 'Neznámý uživatel'}</span></div>
                  <div>Dne: <span className="font-mono">{schedule.cancelledAt ? new Date(schedule.cancelledAt).toLocaleString('cs-CZ') : '—'}</span></div>
                </div>
              </div>
            )}

            {/* Status & Financial Summary Banner */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-4">"""

content = content.replace(old_banner, new_banner)

with open('src/components/modals/ScheduleDetailModal.tsx', 'w') as f:
    f.write(content)
