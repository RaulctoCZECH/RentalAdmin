with open('src/context/AppContext.tsx', 'r') as f:
    content = f.read()

write_off_code = """
  const writeOffSchedule = async (scheduleId: string, reason: string): Promise<void> => {
    try {
      const sch = schedules.find((s) => s.id === scheduleId);
      if (!sch) return;
      await apiClient.finance.updateSchedule(scheduleId, {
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
      );
      addToast('Pohledávka byla úspěšně odepsána.', 'success');
    } catch (error: unknown) {
      addToast(`Nepodařilo se odepsat pohledávku: ${getErrorMessage(error)}`, 'error');
    }
  };
"""

content = content.replace(
    "  const manualMarkSchedulePaid = async (scheduleId: string, note?: string): Promise<void> => {\n    await batchMarkSchedulesPaid([scheduleId], note || 'Ruční vyrovnání / Zápočet');\n  };\n",
    "  const manualMarkSchedulePaid = async (scheduleId: string, note?: string): Promise<void> => {\n    await batchMarkSchedulesPaid([scheduleId], note || 'Ruční vyrovnání / Zápočet');\n  };\n" + write_off_code
)

with open('src/context/AppContext.tsx', 'w') as f:
    f.write(content)
