import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

# Replace state definition
content = content.replace(
    "const [expandedScheduleId, setExpandedScheduleId] = useState<string | null>(null);",
    "const [expandedScheduleIds, setExpandedScheduleIds] = useState<Set<string>>(new Set());"
)

# Replace useEffect reset
content = content.replace(
    "setExpandedScheduleId(null);",
    "setExpandedScheduleIds(new Set());"
)

# Replace onClick toggle
content = content.replace(
    "onClick={() => isPaid ? setExpandedScheduleId((id) => id === sch.id ? null : sch.id) : setSelectedScheduleId(sch.id)}",
    "onClick={() => isPaid ? setExpandedScheduleIds(prev => { const next = new Set(prev); if (next.has(sch.id)) next.delete(sch.id); else next.add(sch.id); return next; }) : setSelectedScheduleId(sch.id)}"
)

# Replace Chevron render
content = content.replace(
    "{isPaid && (expandedScheduleId === sch.id ? <ChevronDown className=\"w-3 h-3 text-slate-500\" /> : <ChevronRight className=\"w-3 h-3 text-slate-500\" />)}",
    "{isPaid && (expandedScheduleIds.has(sch.id) ? <ChevronDown className=\"w-3 h-3 text-slate-500\" /> : <ChevronRight className=\"w-3 h-3 text-slate-500\" />)}"
)

# Replace Accordion expand condition
content = content.replace(
    "{isPaid && expandedScheduleId === sch.id && (",
    "{isPaid && expandedScheduleIds.has(sch.id) && ("
)

# Expand audit panel to full width
content = content.replace(
    "<div className=\"max-w-2xl bg-white border border-rose-200 rounded text-xs overflow-hidden\">",
    "<div className=\"w-full bg-white border border-rose-200 rounded text-xs overflow-hidden\">"
)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
