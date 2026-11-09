import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  LoaderCircle,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { useApp } from '../../context/AppContext';
import type { GpcCommitResult, GpcPreviewTransaction, GpcStatementPreview } from '../../types';

type PreviewFilter = 'all' | 'matched' | 'unmatched';

interface ImportOutcome extends GpcCommitResult {
  statementTotal: number;
}

function formatGpcDate(value: string): string {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}.${month}.${year}` : value;
}

function formatPaymentCount(value: number): string {
  const moduloHundred = value % 100;
  const moduloTen = value % 10;
  if (moduloHundred === 1) return `${value} platba`;
  if (moduloTen >= 2 && moduloTen <= 4 && (moduloHundred < 12 || moduloHundred > 14)) {
    return `${value} platby`;
  }
  return `${value} plateb`;
}

function readGpcFile(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => {
    // ABO/GPC soubory bývají v CP1250; sledovaná pevná pole jsou ASCII.
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder('utf-8').decode(buffer);
    }
    try {
      return new TextDecoder('windows-1250').decode(buffer);
    } catch {
      return new TextDecoder('utf-8').decode(buffer);
    }
  });
}

export const BankImportView: React.FC = () => {
  const { addToast, formatCurrency, refreshFinanceData, setCurrentView } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [transactions, setTransactions] = useState<GpcPreviewTransaction[]>([]);
  const [activeFilter, setActiveFilter] = useState<PreviewFilter>('all');
  const [isParsing, setIsParsing] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importOutcome, setImportOutcome] = useState<ImportOutcome | null>(null);
  const [statementInfo, setStatementInfo] = useState<GpcStatementPreview | null>(null);

  const summary = useMemo(() => transactions.reduce(
    (result, transaction) => {
      result.totalAmountCents += Math.round(transaction.amount * 100);
      if (transaction.status === 'MATCHED') result.matched += 1;
      else result.unmatched += 1;
      return result;
    },
    { matched: 0, unmatched: 0, totalAmountCents: 0 },
  ), [transactions]);

  const filteredTransactions = useMemo(() => {
    if (activeFilter === 'matched') {
      return transactions.filter((transaction) => transaction.status === 'MATCHED');
    }
    if (activeFilter === 'unmatched') {
      return transactions.filter((transaction) => transaction.status === 'UNMATCHED');
    }
    return transactions;
  }, [activeFilter, transactions]);

  const reset = () => {
    setFileName('');
    setTransactions([]);
    setActiveFilter('all');
    setError(null);
    setImportOutcome(null);
    setStatementInfo(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleFile = async (file: File) => {
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (extension !== 'gpc' && extension !== 'txt') {
      setError('Vyberte soubor s příponou .gpc nebo .txt.');
      return;
    }

    setIsParsing(true);
    setError(null);
    setTransactions([]);
    setActiveFilter('all');
    setFileName(file.name);
    setImportOutcome(null);
    setStatementInfo(null);
    try {
      const response = await apiClient.bank.previewGpc(await readGpcFile(file));
      setStatementInfo(response);
      setTransactions(response.payments);
      if (response.payments.length === 0) {
        setError('Výpis neobsahuje žádné příchozí platby. Výdajové záznamy byly ignorovány.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Soubor se nepodařilo načíst.');
    } finally {
      setIsParsing(false);
    }
  };

  const commitStatement = async () => {
    if (transactions.length === 0 || isCommitting || importOutcome || transactions.every(row=>row.isDuplicate)) return;
    setIsCommitting(true);
    setError(null);
    try {
      const result = await apiClient.bank.commitGpc(transactions);
      try {
        await refreshFinanceData();
      } catch {
        // Commit už proběhl; selhání refresh nesmí vypadat jako selhání účetní operace.
        addToast('Výpis je uložený, ale aktuální přehled se nepodařilo obnovit.', 'info');
      }

      setImportOutcome({
        ...result,
        statementTotal: transactions.length,
      });
      addToast(`Nově uloženo ${result.committed}, duplicity ${result.duplicates}, k ručnímu dořešení ${result.unmatched}.`, result.committed ? 'success' : 'info');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Platby se nepodařilo zaúčtovat.';
      setError(message);
      addToast(message, 'error');
    } finally {
      setIsCommitting(false);
    }
  };

  const navigateAfterImport = (destination: 'payments' | 'dashboard') => {
    if (destination === 'payments') {
      sessionStorage.setItem('paymentsTab', 'pending');
      setCurrentView('payments');
    } else {
      setCurrentView('dashboard');
    }
    setImportOutcome(null);
  };

  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files.item(0);
    if (file) void handleFile(file);
  };

  const filterButtonClass = (filter: PreviewFilter): string => (
    `inline-flex items-center rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
      activeFilter === filter
        ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
    }`
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Import bankovního výpisu</h2>
        <p className="mt-1 text-sm text-slate-500">
          Zkontrolujte import. Ruční párování nezařazených plateb proběhne až po jejich bezpečném uložení.
        </p>
      </div>

      {transactions.length === 0 && (
        <div
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
          }}
          onClick={() => inputRef.current?.click()}
          onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
          className={`cursor-pointer rounded-xl border-2 border-dashed p-12 text-center transition-colors ${
            isDragging
              ? 'border-blue-500 bg-blue-50'
              : 'border-slate-300 bg-white hover:border-blue-400 hover:bg-slate-50'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".gpc,.txt,text/plain"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.item(0);
              if (file) void handleFile(file);
            }}
          />
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-primary">
            {isParsing ? <LoaderCircle className="h-7 w-7 animate-spin" /> : <Upload className="h-7 w-7" />}
          </div>
          <h3 className="font-semibold text-slate-900">
            {isParsing ? 'Kontroluji bankovní výpis…' : 'Přetáhněte sem GPC soubor nebo klikněte pro výběr'}
          </h3>
          <p className="mt-2 text-sm text-slate-500">Podporované formáty: .gpc, .txt</p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statementInfo && <section className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-2" aria-label="Kontrola zdroje bankovního výpisu">
        <p>Řádků výpisu: <strong>{statementInfo.totalRecords}</strong> · Příchozí k zaúčtování: {transactions.filter(row=>!row.isDuplicate).length} · Již importované: {transactions.filter(row=>row.isDuplicate).length} · Vynechané: {statementInfo.ignoredRecords.length}</p>
        <p>Příchozí bankovní zdroj: {statementInfo.sourceIncomingHellers} haléřů. V evidenci po zaokrouhlení: {formatCurrency(statementInfo.roundedIncomingHellers/100)}. Rozdíl zaokrouhlení: {statementInfo.roundingDeltaHellers} haléřů.</p>
        {transactions.length>0&&transactions.every(row=>row.isDuplicate)&&<p role="status">Všechny příchozí platby již byly importovány. Žádná nová platba se nezaúčtuje.</p>}
        {statementInfo.ignoredRecords.length>0&&<details><summary>Vynechané řádky výpisu</summary><ul>{statementInfo.ignoredRecords.map(row=><li key={row.line}>Řádek {row.line}: {row.reason}; zdroj {row.sourceAmountHellers} haléřů.<pre className="overflow-auto whitespace-pre text-xs">{row.rawLine}</pre></li>)}</ul></details>}
      </section>}
      {transactions.length > 0 && (
        <div className="space-y-3">
          <section className="sticky top-0 z-20 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-md backdrop-blur-sm">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <div className="flex min-w-0 items-center gap-2 text-slate-700">
                  <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="max-w-64 truncate font-semibold" title={fileName}>{fileName}</span>
                </div>
                <span className="text-slate-500">
                  Celkem <strong className="font-mono text-slate-900">{transactions.length}</strong> plateb
                </span>
                <span className="text-slate-500">
                  Objem <strong className="font-mono text-slate-900">{formatCurrency(summary.totalAmountCents / 100)}</strong>
                </span>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={reset}
                  disabled={isCommitting}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Vybrat jiný soubor
                </button>
                <button
                  type="button"
                  onClick={() => void commitStatement()}
                  disabled={isCommitting || Boolean(importOutcome) || transactions.every(row=>row.isDuplicate)}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {isCommitting && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                  Zaúčtovat výpis ({transactions.length} plateb)
                </button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <button type="button" aria-pressed={activeFilter === 'all'} onClick={() => setActiveFilter('all')} className={filterButtonClass('all')}>
                Všechny ({transactions.length})
              </button>
              <button type="button" aria-pressed={activeFilter === 'matched'} onClick={() => setActiveFilter('matched')} className={filterButtonClass('matched')}>
                <span className={`mr-1.5 h-2 w-2 rounded-full ${activeFilter === 'matched' ? 'bg-emerald-300' : 'bg-emerald-500'}`} />
                Spárováno ({summary.matched})
              </button>
              <button type="button" aria-pressed={activeFilter === 'unmatched'} onClick={() => setActiveFilter('unmatched')} className={filterButtonClass('unmatched')}>
                <span className={`mr-1.5 h-2 w-2 rounded-full ${activeFilter === 'unmatched' ? 'bg-amber-300' : 'bg-amber-500'}`} />
                K dořešení ({summary.unmatched})
              </button>
              <span className="ml-auto hidden text-xs text-slate-400 lg:inline">
                V náhledu se platby neupravují ani ručně nepárují.
              </span>
            </div>
          </section>

          <div className="max-h-[65vh] overflow-auto overscroll-contain rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-[1120px] w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 shadow-[0_1px_0_0_rgb(226_232_240)]">
                <tr>
                  <th className="whitespace-nowrap px-3 py-2">Datum</th>
                  <th className="px-3 py-2">Protiúčet &amp; majitel</th>
                  <th className="px-3 py-2">VS</th>
                  <th className="px-3 py-2">Zpráva pro příjemce</th>
                  <th className="px-3 py-2">Zákazník</th>
                  <th className="px-3 py-2 text-right">Částka</th>
                  <th className="px-3 py-2">Stav</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-sm text-slate-500">
                      V tomto filtru nejsou žádné platby.
                    </td>
                  </tr>
                ) : filteredTransactions.map((transaction, index) => (
                  <tr key={`${transaction.date}-${transaction.vs}-${transaction.amount}-${index}`} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-700">{formatGpcDate(transaction.date)}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <div className="font-mono font-medium text-slate-700">{transaction.counterAccount || '—'}</div>
                      {transaction.counterAccountName && (
                        <div className="mt-0.5 max-w-[220px] truncate text-xs text-slate-500" title={transaction.counterAccountName}>
                          {transaction.counterAccountName}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-slate-800">{transaction.vs || '—'}</td>
                    <td className="px-3 py-2 text-slate-600">
                      <div className="max-w-[240px] truncate" title={transaction.message ?? undefined}>
                        {transaction.message || '—'}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      <div className="max-w-[220px] truncate" title={transaction.customerName ?? undefined}>
                        {transaction.customerName || '—'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-bold text-slate-900">{formatCurrency(transaction.amount)}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {transaction.isDuplicate ? <span className="text-slate-700">Již importováno</span> : transaction.status === 'MATCHED' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" /> Ověřená shoda
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                          <AlertCircle className="h-3 w-3" /> Ruční kontrola
                        </span>
                      )}
                      {transaction.matchWarning&&<p className="mt-1 text-rose-800">{transaction.matchWarning}</p>}
                      <details className="mt-1 text-xs"><summary>Bankovní zdroj a zaokrouhlení</summary><p>Zdroj: {transaction.sourceAmountHellers} haléřů · Rozdíl: {transaction.roundingDeltaHellers} haléřů</p><pre className="overflow-auto max-w-sm whitespace-pre">{transaction.rawLine}</pre></details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {importOutcome && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div role="dialog" aria-modal="true" aria-labelledby="bank-import-result-title" className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-4">
            <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <h3 id="bank-import-result-title" className="text-sm font-semibold text-slate-900">Výpis byl úspěšně zpracován</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Celkem načteno <strong className="text-slate-900">{importOutcome.statementTotal}</strong> transakcí. Zkontrolujte níže stav zpracování.
            </p>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="font-mono text-2xl font-bold text-emerald-700">{importOutcome.matched}</div>
                <div className="mt-1 text-xs font-bold uppercase tracking-wide text-emerald-900">Nově zapsáno</div>
                <p className="mt-2 text-xs leading-5 text-emerald-800">Úspěšně spárováno a zaúčtováno.</p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="font-mono text-2xl font-bold text-amber-700">{importOutcome.unmatched}</div>
                <div className="mt-1 text-xs font-bold uppercase tracking-wide text-amber-900">K dořešení</div>
                <p className="mt-2 text-xs leading-5 text-amber-800">Nezařazené platby čekají na ruční přiřazení.</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="font-mono text-2xl font-bold text-slate-700">{importOutcome.duplicates}</div>
                <div className="mt-1 text-xs font-bold uppercase tracking-wide text-slate-700">Duplicity</div>
                <p className="mt-2 text-xs leading-5 text-slate-600">Již existují v databázi, bezpečně přeskočeno.</p>
              </div>
            </div>

            <div className="mt-7 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {importOutcome.unmatched > 0 && (
                <button
                  type="button"
                  onClick={() => navigateAfterImport('dashboard')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Zpět na přehled
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateAfterImport(importOutcome.unmatched > 0 ? 'payments' : 'dashboard')}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
              >
                {importOutcome.unmatched > 0 ? `Přejít k dořešení (${formatPaymentCount(importOutcome.unmatched)}) →` : 'Přejít na přehled'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
