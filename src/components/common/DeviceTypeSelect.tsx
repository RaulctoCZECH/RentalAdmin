import { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useConfirmation } from './ConfirmDialog';

/** Selection and shared category settings deliberately have separate controls. */
export function DeviceTypeSelect({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const { deviceTypes, devices, addDeviceType, removeDeviceType } = useApp();
  const confirm = useConfirmation();
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const choices = value && !deviceTypes.includes(value) ? [value, ...deviceTypes] : deviceTypes;
  const duplicate = deviceTypes.some(t => t.toLocaleLowerCase('cs') === draft.trim().toLocaleLowerCase('cs'));
  const add = () => {
    if (!draft.trim() || duplicate) return;
    addDeviceType(draft.trim());
    setMessage(`Kategorie „${draft.trim()}“ byla přidána. Nyní ji můžete vybrat.`);
    setDraft('');
  };
  const used = (type: string) => devices.some(d => d.type?.toLocaleLowerCase('cs') === type.toLocaleLowerCase('cs'));
  const remove = async (type: string) => {
    if (used(type)) return;
    if (!await confirm({ title: 'Odebrat kategorii?', message: `Kategorie „${type}“ už nebude v nabídce pro žádné zařízení.`, confirmLabel: 'Odebrat kategorii', cancelLabel: 'Ponechat kategorii' })) return;
    if (used(type)) return;
    removeDeviceType(type);
    if (value === type) onChange('');
    setMessage(`Kategorie „${type}“ byla odebrána.`);
  };
  return <div className="min-w-0">
    <label htmlFor={id} className="block font-semibold text-ink-secondary mb-1">Typ zařízení *</label>
    <select id={id} name="deviceType" required value={value} onChange={e => onChange(e.target.value)} className="w-full min-w-0 px-3 py-2 bg-surface border border-rule-strong rounded-md text-ink">
      <option value="" disabled>Vyberte kategorii</option>
      {choices.map(type => <option key={type} value={type}>{type}</option>)}
    </select>
    <button type="button" aria-expanded={expanded} aria-controls={`${id}-management`} onClick={() => setExpanded(!expanded)} className="mt-1 min-h-[44px] text-primary-ink font-medium text-left">{expanded ? 'Zavřít správu kategorií' : 'Spravovat kategorie'}</button>
    <div id={`${id}-management`} hidden={!expanded} className="mt-1 p-3 border border-rule rounded-md space-y-3">
      <p className="text-ink-secondary">Kategorie se ukládají ihned v tomto prohlížeči, nezávisle na uložení zařízení.</p>
      <div>
        <label htmlFor={`${id}-new`} className="block font-semibold text-ink-secondary mb-1">Nová kategorie</label>
        <input id={`${id}-new`} name={`${id}-new`} value={draft} onChange={e => { setDraft(e.target.value); setMessage(''); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md text-ink" />
        {duplicate && <p className="mt-1 text-ink-secondary">Tato kategorie už existuje.</p>}
        <button type="button" disabled={!draft.trim() || duplicate} onClick={add} className="mt-2 px-3 min-h-[44px] border border-rule-strong rounded-md text-primary-ink disabled:opacity-50">Přidat kategorii</button>
      </div>
      <ul className="max-h-52 overflow-y-auto divide-y divide-rule">
        {deviceTypes.map(type => <li key={type} className="flex items-center justify-between gap-2 py-2">
          <span className="min-w-0 break-words text-ink">{type}{used(type) && <span className="block text-muted">Používá se u zařízení</span>}</span>
          <button type="button" disabled={used(type)} aria-label={`Odebrat kategorii ${type}`} onClick={() => void remove(type)} className="shrink-0 min-h-[44px] px-2 text-danger disabled:text-muted disabled:opacity-60">Odebrat</button>
        </li>)}
      </ul>
    </div>
    <p role="status" className="text-ink-secondary">{message}</p>
  </div>;
}
