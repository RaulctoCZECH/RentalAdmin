import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import { accessEntries, accessGroups, userPermissions, type Permission } from '../../../server/src/shared/access';
import { Button } from '../ui/Button';
import { useSettingsDraftGuard } from './useSettingsDraftGuard';
import { useConfirmation } from '../common/ConfirmDialog';

interface Role {
  id: string;
  name: string;
  builtIn?: boolean;
  revision?: number;
  permissions: Permission[];
}
interface Account {
  id: string;
  email: string;
  fullName: string;
  roleId: string | null;
  state: 'active' | 'inactive' | 'invited';
}
interface AccessDirectory { roles: Role[]; accounts: Account[] }
const field = 'w-full rounded-control border border-field-border bg-surface text-ink px-3 py-2';
const permissionText = (key: Permission) => accessEntries.find(([id]) => id === key)?.[1] ?? key;

export function AccessSettings() {
  const [directory, setDirectory] = useState<AccessDirectory>();
  const [editor, setEditor] = useState<Role | null>(null);
  const [assignment, setAssignment] = useState<Record<string, string>>({});
  const [moveRole, setMoveRole] = useState('');
  const [invite, setInvite] = useState({ fullName: '', email: '', roleId: 'user' });
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const confirm = useConfirmation();
  const savedEditor = directory?.roles.find(role => role.id === editor?.id);
  useSettingsDraftGuard(Boolean(editor && !editor.builtIn &&
    (editor.name !== (savedEditor?.name ?? '') ||
      editor.permissions.join(',') !== (savedEditor?.permissions ?? userPermissions).join(','))));

  const load = () => api.get<AccessDirectory>('/access').then(setDirectory);
  useEffect(() => { void load().catch(cause => setError(getErrorMessage(cause))); }, []);

  async function action(operation: () => Promise<unknown>, success: string) {
    if (busy) return false;
    setBusy(true); setError(''); setMessage('');
    try { await operation(); await load(); setMessage(success); return true; }
    catch (cause) { setError(getErrorMessage(cause)); return false; }
    finally { setBusy(false); }
  }

  const inUse = (id: string) => directory?.accounts.filter(account => account.roleId === id) ?? [];
  async function toggle(id: Permission, enabled: boolean) {
    if (!editor) return;
    const chosen = new Set(editor.permissions);
    if (enabled) {
      const add = (key: Permission) => {
        chosen.add(key);
        const item = accessEntries.find(([entry]) => entry === key);
        for (const required of item?.slice(4) ?? []) add(required as Permission);
      };
      add(id);
      const added = [...chosen].filter(key => key !== id && !editor.permissions.includes(key));
      if (added.length && !await confirm({title:'Zapnout i potřebná práva?',message:added.map(permissionText).join(', '),confirmLabel:'Zapnout práva'})) return;
    } else {
      chosen.delete(id);
      let changed = true;
      while (changed) {
        changed = false;
        for (const [key, , , , ...required] of accessEntries) {
          if (chosen.has(key) && required.some(value => !chosen.has(value))) {
            chosen.delete(key); changed = true;
          }
        }
      }
      const removed = editor.permissions.filter(key => key !== id && !chosen.has(key));
      if (removed.length && !await confirm({title:'Vypnout i závislá práva?',message:removed.map(permissionText).join(', '),confirmLabel:'Vypnout práva'})) return;
    }
    setEditor({...editor,permissions:[...chosen]});
  }

  async function saveRole(event: React.FormEvent) {
    event.preventDefault();
    if (!editor) return;
    const baseline = directory?.roles.find(role => role.id === editor.id);
    const added = editor.permissions.filter(key => !baseline?.permissions.includes(key));
    const removed = baseline?.permissions.filter(key => !editor.permissions.includes(key)) ?? [];
    if (baseline && (added.length || removed.length) && !await confirm({
      title:'Uložit změnu práv?',
      message:`Dotčené účty: ${inUse(editor.id).length}. Přidáno: ${added.map(permissionText).join(', ') || '—'}. Odebráno: ${removed.map(permissionText).join(', ') || '—'}.`,
      confirmLabel:'Uložit práva',
    })) return;
    const data = {name:editor.name, permissions:editor.permissions, revision:editor.revision};
    if (await action(() => baseline ? api.put('/access/roles/'+editor.id,data) : api.post('/access/roles',data),'Role byla uložena.')) setEditor(null);
  }

  async function removeRole(role: Role) {
    if (inUse(role.id).length) { setMoveRole(role.id); return; }
    if (!await confirm({title:'Smazat roli '+role.name+'?',message:'Role zmizí z nabídky. Historie změn zůstane dostupná.',confirmLabel:'Smazat roli'})) return;
    if (await action(() => api.delete('/access/roles/'+role.id),'Role byla smazána.')) {
      setMoveRole(''); if (editor?.id === role.id) setEditor(null);
    }
  }

  async function assign(account: Account, deactivate = false) {
    const roleId = assignment[account.id] || account.roleId || 'user';
    const targetRole = directory?.roles.find(role => role.id === roleId);
    const formerRole = directory?.roles.find(role => role.id === account.roleId);
    const gained = targetRole?.permissions.filter(key => !formerRole?.permissions.includes(key)) ?? [];
    const lost = formerRole?.permissions.filter(key => !targetRole?.permissions.includes(key)) ?? [];
    if (!await confirm({
      title:deactivate ? 'Deaktivovat účet?' : 'Změnit roli účtu?',
      message:deactivate ? 'Aktivní relace a pozvánky budou odvolané.' :
        `Nová role: ${targetRole?.name}. Přidáno: ${gained.map(permissionText).join(', ') || '—'}. Odebráno: ${lost.map(permissionText).join(', ') || '—'}.`,
      confirmLabel:deactivate ? 'Deaktivovat účet' : 'Potvrdit přeřazení',
    })) return;
    await action(() => api.patch('/access/accounts/'+account.id,{roleId,deactivate}),deactivate ? 'Účet byl deaktivován.' : 'Účet byl přeřazen.');
  }

  async function sendInvite(event: React.FormEvent) {
    event.preventDefault(); setLink('');
    await action(async () => {
      const result = await api.post<{token:string}>('/access/invitations',invite);
      setLink(location.origin+'/#pozvanka='+result.token);
    },'Pozvánka je připravená k předání.');
  }

  if (!directory) return <p role={error ? 'alert' : 'status'}>{error || 'Načítám účty a role…'}</p>;
  const moveAccounts = moveRole ? inUse(moveRole) : [];
  return <div className="space-y-5">
    {error && <p role="alert" className="panel p-3 text-danger">{error}</p>}
    {message && <p role="status" className="panel p-3 text-success">{message}</p>}
    <section className="panel p-4 space-y-3" aria-label="Role">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h3 className="text-ink font-semibold">Role</h3>
        <Button type="button" onClick={() => setEditor({id:'',name:'',permissions:[...userPermissions]})}>Zkopírovat Uživatele</Button>
      </div>
      <ul className="divide-y divide-rule">{directory.roles.map(role => <li key={role.id} className="flex flex-wrap justify-between items-center gap-2 py-2">
        <span>{role.name} <span className="text-muted text-sm">· {inUse(role.id).length} účtů</span></span>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => setEditor({...role})}>{role.builtIn ? 'Zobrazit práva' : 'Upravit roli'}</Button>
          {!role.builtIn && <Button type="button" variant="secondary" disabled={busy} onClick={() => void removeRole(role)}>Smazat roli</Button>}
        </div>
      </li>)}</ul>
    </section>
    {editor && <form className="panel p-4 space-y-4" onSubmit={saveRole} aria-label="Editor role">
      <h3 className="font-semibold">{editor.builtIn ? 'Práva vestavěné role' : 'Editor role'}</h3>
      <label className="block">Název role<input className={field} value={editor.name} disabled={editor.builtIn} onChange={event => setEditor({...editor,name:event.target.value})} required maxLength={80}/></label>
      <div className="grid md:grid-cols-2 gap-4">
        {accessGroups.map(([group, rights]) => <fieldset className="rounded-control border border-rule p-3" key={group}>
          <legend className="font-semibold px-1">{group}</legend>
          {rights.map(([id,label,,, ...required]) => {
            const delegable = accessEntries.find(([key]) => key === id)?.[3];
            return <label className="flex items-start gap-2 py-1 text-sm" key={id}>
              <input type="checkbox" className="mt-0.5" disabled={Boolean(editor.builtIn || !delegable)} checked={editor.permissions.includes(id)} onChange={event => void toggle(id,event.target.checked)}/>
              <span>{label}{!delegable && <span className="block text-muted text-xs">Vyhrazené vestavěnému Správci</span>}{required.length>0 && <span className="block text-muted text-xs">Vyžaduje {required.map(permissionText).join(', ')}</span>}</span>
            </label>;
          })}
        </fieldset>)}
      </div>
      <div className="flex gap-2">
        {!editor.builtIn && <Button type="submit" disabled={busy}>Uložit roli</Button>}
        <Button type="button" variant="secondary" onClick={() => setEditor(null)}>Zavřít editor</Button>
      </div>
    </form>}
    <section className="panel p-4 space-y-3" aria-label="Účty">
      <h3 className="font-semibold">{moveRole ? 'Přeřadit účty před smazáním role' : 'Účty'}</h3>
      {moveRole && <p role="status">{moveAccounts.length ? 'Nejdřív vyberte náhradní roli u všech uvedených účtů.' : 'Všechny účty byly přeřazeny. Roli lze smazat v seznamu rolí.'} <button type="button" className="record-action" onClick={() => setMoveRole('')}>Všechny účty</button></p>}
      <ul className="divide-y divide-rule">{(moveRole ? moveAccounts : directory.accounts).map(account => <li key={account.id} className="flex flex-wrap items-end gap-2 py-2">
        <div className="flex-1 min-w-48 break-all">{account.fullName || account.email}<p className="text-muted text-sm">{account.email} · {{active:'Aktivní',inactive:'Neaktivní',invited:'Pozván'}[account.state]}</p></div>
        <label className="text-sm">Role účtu {account.email}<select className={field} value={assignment[account.id] || account.roleId || ''} onChange={event => setAssignment({...assignment,[account.id]:event.target.value})}>
          {!account.roleId && <option value="">Bez aktivní role</option>}
          {directory.roles.map(role => <option value={role.id} key={role.id}>{role.name}</option>)}
        </select></label>
        <Button type="button" variant="secondary" disabled={busy || !account.roleId || !assignment[account.id] || assignment[account.id]===account.roleId} onClick={() => void assign(account)}>Přeřadit účet</Button>
        {account.state !== 'inactive' && <Button type="button" variant="secondary" disabled={busy} onClick={() => void assign(account,true)}>Deaktivovat</Button>}
        {account.state !== 'active' && <Button type="button" variant="secondary" onClick={() => setInvite({email:account.email,fullName:account.fullName,roleId:account.roleId || 'user'})}>Připravit novou pozvánku</Button>}
      </li>)}</ul>
    </section>
    <form className="panel p-4 space-y-3" onSubmit={sendInvite} aria-label="Pozvat uživatele">
      <h3 className="font-semibold">Pozvat uživatele</h3>
      <label className="block">Jméno<input className={field} value={invite.fullName} onChange={event => setInvite({...invite,fullName:event.target.value})} required minLength={2}/></label>
      <label className="block">E-mail<input type="email" className={field} value={invite.email} onChange={event => setInvite({...invite,email:event.target.value})} required/></label>
      <label className="block">Role pozvánky<select className={field} value={invite.roleId} onChange={event => setInvite({...invite,roleId:event.target.value})}>
        {directory.roles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
      </select></label>
      <Button type="submit" disabled={busy}>Vytvořit pozvánku</Button>
      {link && <label className="block">Jednorázový odkaz platný 24 hodin<input className={field} readOnly value={link} onFocus={event => event.target.select()}/></label>}
    </form>
  </div>;
}

type AuditEntry = {id:number; section:string; action:string; actor:string; actorName?:string; actorRole?:string; createdAt:string; before?:unknown; after?:unknown; recordId?:string; reason?:string};
export function AccessAudit() {
  const [events,setEvents] = useState<AuditEntry[]>();
  const [error,setError] = useState('');
  useEffect(() => { void api.get<AuditEntry[]>('/access/audit').then(setEvents).catch(cause => setError(getErrorMessage(cause))); }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!events) return <p role="status">Načítám důležité změny…</p>;
  const labels: Record<string,string> = {UNPAIR:'Odpárování platby',GPC_COMMIT:'Zaúčtování GPC',ROLE_NEW:'Vytvoření role',ROLE_EDIT:'Úprava role',ROLE_DROP:'Smazání role',
    ASSIGN:'Přeřazení účtu',DEACTIVATE:'Deaktivace účtu',INVITE:'Pozvánka',ACCEPT:'Přijetí pozvánky'};
  return <section className="panel p-4 space-y-3"><h3 className="font-semibold">Důležité změny</h3>
    {events.length === 0 && <p>Zatím nejsou evidované důležité změny.</p>}
    <ul className="divide-y divide-rule">{events.map(event => <li key={event.id} className="py-2">
      <p>{labels[event.action] || event.section+' · '+event.action} <span className="text-muted text-sm">· {new Date(event.createdAt).toLocaleString('cs-CZ')}</span></p>
      <p className="text-sm">{event.actorName || event.actor} {event.actorRole && '· '+event.actorRole} {event.recordId && '· '+event.recordId}</p>
      {event.reason && <p className="text-sm">{event.reason}</p>}
      {Boolean(event.before || event.after) && <details><summary>Změněné údaje</summary><pre className="overflow-auto text-xs">{JSON.stringify({před:event.before,po:event.after},null,2)}</pre></details>}
    </li>)}</ul>
  </section>;
}
