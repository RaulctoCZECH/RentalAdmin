import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

old_logic = """      // Status filter
      if (historyStatusFilter === 'unpaid') {
        if (s.status === 'paid' || s.remainingAmount <= 0) return false;
      } else if (historyStatusFilter === 'paid') {
        if (s.status !== 'paid' && s.remainingAmount > 0) return false;
      }"""

new_logic = """      // Status filter
      if (historyStatusFilter === 'unpaid') {
        if (s.status === 'paid' || s.status === 'cancelled' || s.remainingAmount <= 0) return false;
      } else if (historyStatusFilter === 'paid') {
        if (s.status !== 'paid' && (s.remainingAmount > 0 || s.status === 'cancelled')) return false;
      } else if (historyStatusFilter === 'cancelled') {
        if (s.status !== 'cancelled') return false;
      }"""

content = content.replace(old_logic, new_logic)

# Also add the filter button to the UI
old_buttons = """                <button
                  onClick={() => setHistoryStatusFilter('paid')}
                  className={`px-2.5 py-0.5 rounded-sm transition-all flex items-center gap-1 ${
                    historyStatusFilter === 'paid'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-800 hover:text-emerald-950'
                  }`}
                >
                  <span>Zaplacené ({paidCount})</span>
                </button>"""

new_buttons = """                <button
                  onClick={() => setHistoryStatusFilter('paid')}
                  className={`px-2.5 py-0.5 rounded-sm transition-all flex items-center gap-1 ${
                    historyStatusFilter === 'paid'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-800 hover:text-emerald-950'
                  }`}
                >
                  <span>Zaplacené ({paidCount})</span>
                </button>
                <button
                  onClick={() => setHistoryStatusFilter('cancelled')}
                  className={`px-2.5 py-0.5 rounded-sm transition-all flex items-center gap-1 ${
                    historyStatusFilter === 'cancelled'
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'text-rose-800 hover:text-rose-950'
                  }`}
                >
                  <span>Odpis / Storno ({cancelledCount})</span>
                </button>"""

content = content.replace(old_buttons, new_buttons)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
