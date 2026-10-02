import re

with open('src/components/modals/ScheduleDetailModal.tsx', 'r') as f:
    content = f.read()

old_handler = """              <button
                type="button"
                disabled={!writeOffReason.trim()}
                onClick={() => {
                  writeOffSchedule(schedule.id, writeOffReason.trim());
                  setIsWriteOffModalOpen(false);
                  setWriteOffReason('');
                }}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >"""

new_handler = """              <button
                type="button"
                disabled={!writeOffReason.trim()}
                onClick={async () => {
                  const success = await writeOffSchedule(schedule.id, writeOffReason.trim());
                  if (success) {
                    setIsWriteOffModalOpen(false);
                    setWriteOffReason('');
                    setSelectedScheduleId(null);
                  }
                }}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >"""

content = content.replace(old_handler, new_handler)

with open('src/components/modals/ScheduleDetailModal.tsx', 'w') as f:
    f.write(content)
