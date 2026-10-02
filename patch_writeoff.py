import re

with open('src/context/AppContext.tsx', 'r') as f:
    content = f.read()

# Update signature
content = content.replace(
    "writeOffSchedule: (scheduleId: string, reason: string) => Promise<void>;",
    "writeOffSchedule: (scheduleId: string, reason: string) => Promise<boolean>;"
)

content = content.replace(
    "const writeOffSchedule = async (scheduleId: string, reason: string): Promise<void> => {",
    "const writeOffSchedule = async (scheduleId: string, reason: string): Promise<boolean> => {"
)

# Return values
content = content.replace(
    "if (!sch) return;",
    "if (!sch) return false;"
)

content = content.replace(
    "addToast('Pohledávka byla úspěšně odepsána.', 'success');",
    "addToast('Pohledávka byla úspěšně odepsána.', 'success');\n      return true;"
)

content = content.replace(
    "addToast(`Nepodařilo se odepsat pohledávku: ${getErrorMessage(error)}`, 'error');",
    "addToast(`Nepodařilo se odepsat pohledávku: ${getErrorMessage(error)}`, 'error');\n      return false;"
)

with open('src/context/AppContext.tsx', 'w') as f:
    f.write(content)
