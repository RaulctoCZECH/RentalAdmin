import { SecurityTab } from "./SecurityTab";
import React, { useRef, useState } from 'react';
import { 
  Building, 
  Calendar, 
  Database,
  Download,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Info
} from 'lucide-react';
import { Users, Key, Shield, UserCog, UserCheck, UserX, Edit, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { AppUser } from '../../types';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';


const UserManagementTab: React.FC = () => {
  const { users, addUser, updateUserRole, toggleUserStatus, currentUser, updateUser, addToast } = useApp();
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [newLogin, setNewLogin] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'cashier'>('cashier');

  // Edit User State
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [editLogin, setEditLogin] = useState('');
  const [editFullName, setEditFullName] = useState('');

  // Reset Password State
  const [resetPwdUser, setResetPwdUser] = useState<AppUser | null>(null);
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [requirePwdChange, setRequirePwdChange] = useState(true);
  const editDialogRef = useRef<HTMLDivElement>(null);
  const resetPasswordDialogRef = useRef<HTMLDivElement>(null);

  useOnClickOutside(editDialogRef, () => setEditingUser(null), Boolean(editingUser));
  useOnClickOutside(resetPasswordDialogRef, () => setResetPwdUser(null), Boolean(resetPwdUser));
  useOnEscape(() => setEditingUser(null), Boolean(editingUser) && !resetPwdUser);
  useOnEscape(() => setResetPwdUser(null), Boolean(resetPwdUser));

  const handleAddUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (newLogin && newFullName) {
      addUser({ login: newLogin, fullName: newFullName, role: newRole, isActive: true });
      setIsAddUserOpen(false);
      setNewLogin('');
      setNewFullName('');
      setNewRole('cashier');
    }
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingUser && editLogin && editFullName) {
      updateUser(editingUser.id, { login: editLogin, fullName: editFullName });
      setEditingUser(null);
    }
  };

  const handleResetPwdSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd !== confirmPwd) {
      addToast('Nová hesla se neshodují.', 'error');
      return;
    }
    if (newPwd.length < 6) {
      addToast('Heslo musí mít alespoň 6 znaků.', 'error');
      return;
    }
    if (resetPwdUser) {
      updateUser(resetPwdUser.id, { requirePasswordChange: requirePwdChange });
      addToast(`Heslo pro uživatele ${resetPwdUser.fullName} bylo změněno.`, 'success');
      setResetPwdUser(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">Organizace a uživatelé</h2>
          <p className="text-sm text-slate-500">Správa přístupů a rolí pro zaměstnance.</p>
        </div>
        <button 
          onClick={() => setIsAddUserOpen(true)}
          className="px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-lg text-sm font-medium shadow-sm transition-colors flex items-center gap-2 cursor-pointer"
        >
          <UserCog className="w-4 h-4" />
          <span>Nový uživatel</span>
        </button>
      </div>

      {isAddUserOpen && (
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm animate-in fade-in slide-in-from-top-4">
          <h3 className="text-sm font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Vytvořit nového uživatele</h3>
          <form onSubmit={handleAddUser} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Přihlašovací jméno (Login)</label>
              <input required value={newLogin} onChange={e => setNewLogin(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 outline-none text-sm" placeholder="např. novak" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Jméno a příjmení</label>
              <input required value={newFullName} onChange={e => setNewFullName(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 outline-none text-sm" placeholder="např. Jan Novák" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
              <select value={newRole} onChange={e => setNewRole(e.target.value as 'admin'|'cashier')} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 outline-none text-sm">
                <option value="cashier">Běžný operátor / Pokladník</option>
                <option value="admin">Správce systému</option>
              </select>
            </div>
            <div className="flex items-end gap-2">
              <button type="button" onClick={() => setIsAddUserOpen(false)} className="px-3 py-1.5 text-slate-600 hover:bg-slate-50 border border-slate-200 rounded text-sm flex-1 cursor-pointer">Zrušit</button>
              <button type="submit" className="px-3 py-1.5 bg-primary hover:bg-primary-hover text-white rounded text-sm font-medium flex-1 cursor-pointer">Vytvořit</button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <table className="w-full text-left text-sm whitespace-nowrap">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 font-semibold text-slate-700">Uživatel</th>
              <th className="px-4 py-3 font-semibold text-slate-700">Role</th>
              <th className="px-4 py-3 font-semibold text-slate-700">Stav</th>
              <th className="px-4 py-3 font-semibold text-slate-700 text-right">Akce</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map(u => (
              <tr key={u.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{u.fullName}</div>
                  <div className="text-xs text-slate-500 font-mono">login: {u.login}</div>
                </td>
                <td className="px-4 py-3">
                  <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${u.role === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                    {u.role === 'admin' ? <Shield className="w-3.5 h-3.5" /> : <Users className="w-3.5 h-3.5" />}
                    {u.role === 'admin' ? 'Správce systému' : 'Běžný operátor'}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${u.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'}`}>
                    {u.isActive ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                    {u.isActive ? 'Aktivní' : 'Neaktivní'}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <button 
                      onClick={() => { setEditingUser(u); setEditLogin(u.login); setEditFullName(u.fullName); }}
                      className="p-1.5 text-slate-600 hover:text-primary hover:bg-blue-50 rounded transition-colors cursor-pointer"
                      title="Upravit login / jméno"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={() => { setResetPwdUser(u); setNewPwd(''); setConfirmPwd(''); setRequirePwdChange(true); }}
                      className="p-1.5 text-slate-600 hover:text-primary hover:bg-blue-50 rounded transition-colors cursor-pointer"
                      title="Změnit heslo"
                    >
                      <Key className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={() => updateUserRole(u.id, u.role === 'admin' ? 'cashier' : 'admin')}
                      disabled={u.id === currentUser?.id}
                      className="px-2 py-1 text-xs text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50 hover:text-primary disabled:opacity-50 transition-colors ml-1 cursor-pointer"
                      title={u.id === currentUser?.id ? 'Nemůžete změnit vlastní administrátorskou roli' : 'Změnit roli'}
                    >
                      Změnit roli
                    </button>
                    <button 
                      onClick={() => toggleUserStatus(u.id, !u.isActive)}
                      disabled={u.id === currentUser?.id}
                      className={`px-2 py-1 text-xs border rounded transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ml-1 ${u.isActive ? 'text-rose-600 bg-white border-slate-200 hover:bg-rose-50 hover:border-rose-200' : 'text-emerald-600 bg-white border-slate-200 hover:bg-emerald-50 hover:border-emerald-200'}`}
                      title={u.id === currentUser?.id ? 'Nemůžete deaktivovat vlastní administrátorský účet' : (u.isActive ? 'Deaktivovat' : 'Aktivovat')}
                    >
                      {u.isActive ? 'Deaktivovat' : 'Aktivovat'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div ref={editDialogRef} role="dialog" aria-modal="true" className="bg-white rounded-lg shadow-xl border border-slate-200 w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">Úprava uživatele</h3>
              <button onClick={() => setEditingUser(null)} className="text-slate-600 hover:text-slate-600 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
            <form onSubmit={handleEditSubmit} className="p-3 space-y-2 text-sm">
              <div>
                <label className="block text-slate-700 mb-1 font-medium text-xs">Jméno a příjmení</label>
                <input required value={editFullName} onChange={e => setEditFullName(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 focus:outline-none" />
              </div>
              <div>
                <label className="block text-slate-700 mb-1 font-medium text-xs">Přihlašovací jméno (Login)</label>
                <input required value={editLogin} onChange={e => setEditLogin(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 focus:outline-none" />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setEditingUser(null)} className="px-3 py-1.5 text-slate-600 hover:bg-slate-50 border border-slate-200 rounded cursor-pointer">Zrušit</button>
                <button type="submit" className="px-3 py-1.5 bg-primary text-white rounded hover:bg-primary-hover font-medium cursor-pointer">Uložit změny</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetPwdUser && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div ref={resetPasswordDialogRef} role="dialog" aria-modal="true" className="bg-white rounded-lg shadow-xl border border-slate-200 w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-semibold text-slate-800 text-sm">Nastavit nové heslo pro: {resetPwdUser.fullName}</h3>
              <button onClick={() => setResetPwdUser(null)} className="text-slate-600 hover:text-slate-600 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
            <form onSubmit={handleResetPwdSubmit} className="p-3 space-y-2 text-sm">
              <div>
                <label className="block text-slate-700 mb-1 font-medium text-xs">Nové heslo</label>
                <input type="password" required value={newPwd} onChange={e => setNewPwd(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 focus:outline-none" />
              </div>
              <div>
                <label className="block text-slate-700 mb-1 font-medium text-xs">Potvrzení nového hesla</label>
                <input type="password" required value={confirmPwd} onChange={e => setConfirmPwd(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 focus:outline-none" />
              </div>
              <label className="flex items-center gap-2 cursor-pointer mt-3">
                <input type="checkbox" checked={requirePwdChange} onChange={e => setRequirePwdChange(e.target.checked)} className="rounded text-primary border-slate-300" />
                <span className="text-xs text-slate-700 leading-tight">Vyžadovat změnu hesla při příštím přihlášení</span>
              </label>
              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setResetPwdUser(null)} className="px-3 py-1.5 text-slate-600 hover:bg-slate-50 border border-slate-200 rounded cursor-pointer">Zrušit</button>
                <button type="submit" className="px-3 py-1.5 bg-primary text-white rounded hover:bg-primary-hover font-medium cursor-pointer">Nastavit heslo</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export const SettingsView: React.FC = () => {
  const { settings, updateSettings, currentUser, setCurrentUser, users } = useApp();

  // Form states
  const [activeTab, setActiveTab] = useState<'general' | 'users' | 'security'>('general');
  const [companyName, setCompanyName] = useState(settings.companyName || '');
  const [ico, setIco] = useState(settings.ico || '');
  const [dic, setDic] = useState(settings.dic || '');
  const [address, setAddress] = useState(settings.address || '');
  const [contactEmail, setContactEmail] = useState(settings.contactEmail || '');
  const [contactPhone, setContactPhone] = useState(settings.contactPhone || '');
  const [bankAccount, setBankAccount] = useState(settings.bankAccount || '');
  const [bankCode, setBankCode] = useState(settings.bankCode || '');
  
  const [defaultDueDays, setDefaultDueDays] = useState(settings.defaultDueDays || 15);
  const [overdueGraceDays, setOverdueGraceDays] = useState(settings.overdueGraceDays || 14);
  const [autoPairByName, setAutoPairByName] = useState(settings.autoPairByName ?? true);
  const [allowPartialPayments, setAllowPartialPayments] = useState(settings.allowPartialPayments ?? true);

  const [savedSuccess, setSavedSuccess] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({
      ...settings,
      companyName,
      ico,
      dic,
      address,
      contactEmail,
      contactPhone,
      bankAccount,
      bankCode,
      defaultDueDays,
      overdueGraceDays,
      autoPairByName,
      allowPartialPayments,
    });
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 max-w-5xl mx-auto pb-12">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Nastavení systému</h2>
          <div className="flex gap-4 mt-2 border-b border-slate-200">
            <button 
              onClick={() => setActiveTab('general')}
              className={`pb-2 text-sm font-semibold border-b-2 transition-colors ${activeTab === 'general' ? 'border-blue-600 text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              Obecné nastavení
            </button>
            {currentUser?.role === 'admin' && (
              <button 
                onClick={() => setActiveTab('users')}
                className={`pb-2 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${activeTab === 'users' ? 'border-blue-600 text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
              >
                <Users className="w-4 h-4" /> Organizace a uživatelé
              </button>
            )}
            <button 
              onClick={() => setActiveTab('security')}
              className={`pb-2 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${activeTab === 'security' ? 'border-blue-600 text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              <Shield className="w-4 h-4" /> Zabezpečení
            </button>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          {/* DEMO ROLE SWITCHER */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md border border-slate-200">
            <span className="text-xs font-bold text-slate-600 uppercase ml-1 mr-1">Demo:</span>
            {users.map(u => (
              <button
                key={u.id}
                onClick={() => {
                  setCurrentUser(u);
                  if (u.role !== 'admin' && activeTab === 'users') setActiveTab('general');
                }}
                className={`px-2 py-1 rounded text-xs font-medium transition-colors ${currentUser?.id === u.id ? 'bg-white shadow-sm text-blue-700' : 'text-slate-600 hover:bg-slate-200/50'}`}
              >
                {u.role === 'admin' ? 'Správce' : 'Pokladník'}
              </button>
            ))}
          </div>

          {savedSuccess && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-sm font-semibold shadow-sm animate-in fade-in slide-in-from-top-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>Nastavení uloženo</span>
            </div>
          )}
        </div>
      </div>

      {activeTab === 'users' ? (
        <UserManagementTab />
      ) : activeTab === 'security' ? (
        <SecurityTab />
      ) : (
      <div className="space-y-4">
      <form onSubmit={handleSave} className="space-y-4">
        
        {/* KARTA 1: ÚDAJE SPOLEČNOSTI & DOKLADY O PLATBÁCH */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building className="w-4 h-4 text-primary" />
            <span>Údaje společnosti & Doklady o platbách</span>
          </h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Název společnosti</label>
              <input type="text" value={companyName} onChange={e => setCompanyName(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" placeholder="Např. TECH-RENT Pro s.r.o." />
            </div>
            
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">IČO</label>
              <input type="text" value={ico} onChange={e => setIco(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">DIČ</label>
              <input type="text" value={dic} onChange={e => setDic(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>
            
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Sídlo / Fakturační adresa</label>
              <input type="text" value={address} onChange={e => setAddress(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Kontaktní e-mail</label>
              <input type="email" value={contactEmail} onChange={e => setContactEmail(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Kontaktní telefon</label>
              <input type="text" value={contactPhone} onChange={e => setContactPhone(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Číslo účtu</label>
              <input type="text" value={bankAccount} onChange={e => setBankAccount(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Kód banky</label>
              <input type="text" value={bankCode} onChange={e => setBankCode(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm font-mono" />
            </div>

            <div className="md:col-span-2 pt-2">
              <div className="flex items-start gap-2 text-sm text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-100">
                <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                <p>Tyto údaje (včetně telefonu a e-mailu) slouží jako výchozí vzor pro nově vystavené doklady o platbě hotově i převodem.</p>
              </div>
            </div>
          </div>
          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button type="submit" className="px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-lg text-sm font-medium transition-colors shadow-sm shadow-blue-600/20">
              Uložit údaje společnosti
            </button>
          </div>
        </div>

        {/* KARTA 2: PRAVIDLA EVIDENCE & PÁROVÁNÍ PLATEB */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-3">
            <Calendar className="w-4 h-4 text-primary" />
            <span>Pravidla evidence & Párování plateb</span>
          </h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Výchozí den splatnosti v měsíci</label>
              <input type="number" min="1" max="31" value={defaultDueDays} onChange={e => setDefaultDueDays(Number(e.target.value))} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Tolerance po splatnosti (dny)</label>
              <input type="number" min="0" max="60" value={overdueGraceDays} onChange={e => setOverdueGraceDays(Number(e.target.value))} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm font-mono" />
            </div>

            <div className="md:col-span-2 space-y-4 pt-2">
              <label className="flex items-center justify-between cursor-pointer group">
                <div className="pr-4">
                  <div className="text-sm font-medium text-slate-800">Automaticky párovat podle shody částky a jména (pokud chybí variabilní symbol)</div>
                </div>
                <button type="button" onClick={() => setAutoPairByName(!autoPairByName)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${autoPairByName ? 'bg-primary' : 'bg-slate-200'}`}>
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${autoPairByName ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </label>

              <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100">
                <div className="pr-4">
                  <div className="text-sm font-medium text-slate-800">Povolit částečné úhrady předpisů</div>
                </div>
                <button type="button" onClick={() => setAllowPartialPayments(!allowPartialPayments)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${allowPartialPayments ? 'bg-primary' : 'bg-slate-200'}`}>
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${allowPartialPayments ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </label>
            </div>
          </div>
          
          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button type="submit" className="px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-lg text-sm font-medium transition-colors shadow-sm shadow-blue-600/20">
              Uložit pravidla
            </button>
          </div>
        </div>
      </form>

      {/* KARTA 3: SPRÁVA DAT & ZÁLOHOVÁNÍ */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
        <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-3">
          <Database className="w-4 h-4 text-primary" />
          <span>Správa dat & Zálohování</span>
        </h3>

        <div className="space-y-8">
          {/* A) Záloha a export dat */}
          <div>
            <h4 className="text-sm font-semibold text-slate-800 mb-3">Záloha a export dat</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <button onClick={() => downloadFile('zaloha_db.sqlite', 'mock_data')} className="flex flex-col items-center justify-center gap-2 p-4 border border-slate-200 rounded-xl hover:bg-slate-50 hover:border-blue-300 transition-colors group">
                <Download className="w-6 h-6 text-primary group-hover:scale-110 transition-transform" />
                <span className="text-sm font-medium text-slate-700 text-center leading-tight">Databáze SQLite<br/>(.sqlite)</span>
              </button>
              <button onClick={() => downloadFile('export.xlsx', 'mock_data')} className="flex flex-col items-center justify-center gap-2 p-4 border border-slate-200 rounded-xl hover:bg-slate-50 hover:border-emerald-300 transition-colors group">
                <FileSpreadsheet className="w-6 h-6 text-emerald-600 group-hover:scale-110 transition-transform" />
                <span className="text-sm font-medium text-slate-700 text-center leading-tight">Tabulka Excel<br/>(.xlsx)</span>
              </button>
              <button onClick={() => downloadFile('export.csv', 'mock_data')} className="flex flex-col items-center justify-center gap-2 p-4 border border-slate-200 rounded-xl hover:bg-slate-50 hover:border-slate-300 transition-colors group">
                <Download className="w-6 h-6 text-slate-600 group-hover:scale-110 transition-transform" />
                <span className="text-sm font-medium text-slate-700 text-center leading-tight">Formát CSV<br/>(.csv)</span>
              </button>
              <button onClick={() => downloadFile('export.json', 'mock_data')} className="flex flex-col items-center justify-center gap-2 p-4 border border-slate-200 rounded-xl hover:bg-slate-50 hover:border-purple-300 transition-colors group">
                <Database className="w-6 h-6 text-purple-600 group-hover:scale-110 transition-transform" />
                <span className="text-sm font-medium text-slate-700 text-center leading-tight">Formát JSON<br/>(.json)</span>
              </button>
            </div>
          </div>

          {/* B) Obnovení ze zálohy */}
          <div className="pt-6 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-800 mb-3">Obnovení ze zálohy</h4>
            <div className="border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/50 p-5 flex flex-col items-center justify-center text-center hover:bg-slate-50 hover:border-blue-400 transition-colors cursor-pointer mb-4">
              <UploadCloud className="w-8 h-8 text-slate-600 mb-2" />
              <span className="text-sm font-medium text-slate-700 mb-1">Vyberte nebo přetáhněte záložní soubor (.sqlite, .xlsx, .csv, .json)</span>
              <span className="text-xs text-slate-500">Přetáhněte soubor sem, nebo klikněte pro výběr</span>
            </div>
            
            <div className="flex items-start gap-2.5 p-3 bg-amber-50 rounded-lg border border-amber-200 text-amber-800 mb-4">
              <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
              <p className="text-sm leading-relaxed">
                <strong className="font-semibold">Upozornění:</strong> Obnovením databáze dojde k synchronizaci či přepsání dat. Před obnovou doporučujeme stáhnout aktuální zálohu.
              </p>
            </div>

            <button className="px-5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors">
              Obnovit data ze souboru
            </button>
          </div>
        </div>
      </div>
      </div>
      )}
    </div>
  );
};
