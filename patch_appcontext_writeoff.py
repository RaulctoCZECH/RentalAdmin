with open('src/context/AppContext.tsx', 'r') as f:
    content = f.read()

old_code = """      await apiClient.finance.updateSchedule(scheduleId, {
        paidAmount: String(sch.paidAmount),
        remainingAmount: '0',
        status: 'cancelled',
        note: reason,
      });
      setSchedules((prev) =>
        prev.map((s) => {
          if (s.id === scheduleId) {
            return {
              ...s,
              remainingAmount: 0,
              status: 'cancelled',
              note: reason,
            };
          }
          return s;
        })
      );"""

new_code = """      const now = new Date().toISOString();
      const userEmail = currentUser?.email || 'Neznámý uživatel';
      await apiClient.finance.updateSchedule(scheduleId, {
        paidAmount: String(sch.paidAmount),
        remainingAmount: '0',
        status: 'cancelled',
        note: reason,
        cancelledBy: userEmail,
        cancelledAt: now,
      });
      setSchedules((prev) =>
        prev.map((s) => {
          if (s.id === scheduleId) {
            return {
              ...s,
              remainingAmount: 0,
              status: 'cancelled',
              note: reason,
              cancelledBy: userEmail,
              cancelledAt: now,
            };
          }
          return s;
        })
      );"""

content = content.replace(old_code, new_code)

with open('src/context/AppContext.tsx', 'w') as f:
    f.write(content)
