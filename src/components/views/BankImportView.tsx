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
import { useOnEscape } from '../../hooks/useDismiss';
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

  useOnEscape(() => {
    if (importOutcome) {
      navigateAfterImport(importOutcome.unmatched > 0 ? 'payments' : 'dashboard');
    }
  }, Boolean(importOutcome));

  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files.item(0);
    if (file) void handleFile(file);
  };

  const filterButtonClass = (filter: PreviewFilter): string => (
    `inline-flex items-center rounded-control border px-3 py-2 text-xs font-semibold transition-colors ${
      activeFilter === filter
        ? 'border-muted bg-contrast text-on-solid shadow-sm'
        : 'border-rule bg-surface text-ink-secondary hover:border-rule-strong hover:bg-surface-subtle'
    }`
  );

  return (
    <div className="workspace-page">
      <div className="page-heading">
        <div>
          <h2 className="page-title">Import bankovního výpisu</h2>
          <p className="page-description">
            Zkontrolujte import. Ruční párování nezařazených plateb proběhne až po jejich bezpečném uložení.
          </p>
        </div>
      </div>

      <ol aria-label="Postup importu" className="grid gap-3 border-b border-rule pb-5 text-sm sm:grid-cols-3">
        <li aria-current={transactions.length === 0 ? 'step' : undefined} className={`flex items-center gap-3 ${transactions.length === 0 ? 'font-semibold text-primary-ink' : 'text-muted'}`}>
          <Upload className="h-4 w-4 shrink-0" aria-hidden="true" /> Výběr souboru
        </li>
        <li aria-current={transactions.length > 0 && !importOutcome ? 'step' : undefined} className={`flex items-center gap-3 ${transactions.length > 0 && !importOutcome ? 'font-semibold text-primary-ink' : 'text-muted'}`}>
          <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /> Kontrola plateb
        </li>
        <li aria-current={importOutcome ? 'step' : undefined} className={`flex items-center gap-3 ${importOutcome ? 'font-semibold text-primary-ink' : 'text-muted'}`}>
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> Zaúčtování
        </li>
      </ol>

      {transactions.length === 0 && (
        <div
          role="button"
          aria-label="Vybrat GPC bankovní výpis"
          aria-busy={isParsing}
          tabIndex={0}
          onKeyDownCapture={(event) => { if (event.key === 'Enter' || event.key === ' ') event.preventDefault(); }}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click(); }}
          onClick={() => inputRef.current?.click()}
          onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
          className={`cursor-pointer rounded-panel border border-dashed import-dropzone text-center transition-colors ${
            isDragging
              ? 'border-primary bg-primary-soft'
              : 'border-rule-strong bg-surface hover:border-primary hover:bg-surface-subtle'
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
          <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-control bg-primary-soft text-primary-ink">
            {isParsing ? <LoaderCircle className="h-7 w-7 animate-spin" /> : <Upload className="h-7 w-7" />}
          </div>
          <h3 className="font-semibold text-ink">
            {isParsing ? 'Kontroluji bankovní výpis…' : 'Přetáhněte sem GPC soubor nebo klikněte pro výběr'}
          </h3>
          <p className="mt-2 text-sm text-muted">Podporované formáty: .gpc, .txt</p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-danger-border bg-danger-soft p-4 text-sm text-danger" role="alert">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statementInfo && <section className="panel p-5 text-sm space-y-3" aria-label="Kontrola zdroje bankovního výpisu">
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div><dt className="text-xs text-muted">Řádků výpisu</dt><dd className="mt-1 text-xl font-semibold tabular-nums text-ink">{statementInfo.totalRecords}</dd></div>
          <div><dt className="text-xs text-muted">Příchozí k zaúčtování</dt><dd className="mt-1 text-xl font-semibold tabular-nums text-ink">{transactions.filter(row=>!row.isDuplicate).length}</dd></div>
          <div><dt className="text-xs text-muted">Již importované</dt><dd className="mt-1 text-xl font-semibold tabular-nums text-ink">{transactions.filter(row=>row.isDuplicate).length}</dd></div>
          <div><dt className="text-xs text-muted">Vynechané</dt><dd className="mt-1 text-xl font-semibold tabular-nums text-ink">{statementInfo.ignoredRecords.length}</dd></div>
        </dl>
        <p className="text-xs text-ink-secondary pt-2 border-t border-rule tabular-nums">
          Příchozí bankovní zdroj: <strong className="text-ink">{formatCurrency(statementInfo.sourceIncomingHellers / 100)}</strong> ({statementInfo.sourceIncomingHellers} haléřů). V evidenci po zaokrouhlení: <strong className="text-ink">{formatCurrency(statementInfo.roundedIncomingHellers / 100)}</strong>. Rozdíl zaokrouhlení: <strong className="text-ink">{statementInfo.roundingDeltaHellers} haléřů</strong>.
        </p>
        {transactions.length>0&&transactions.every(row=>row.isDuplicate)&&<p role="status" className="rounded-control border border-warning-border/60 bg-warning-soft px-3 py-2 text-xs font-medium text-warning">Všechny příchozí platby již byly importovány. Žádná nová platba se nezaúčtuje.</p>}
        {statementInfo.ignoredRecords.length>0&&<details className="text-xs text-ink-secondary"><summary className="cursor-pointer font-semibold text-ink hover:text-primary-ink">Vynechané řádky výpisu ({statementInfo.ignoredRecords.length})</summary><ul className="mt-2 space-y-1.5 pl-4 list-disc">{statementInfo.ignoredRecords.map(row=><li key={row.line}>Řádek {row.line}: {row.reason}; zdroj {row.sourceAmountHellers} haléřů.<pre className="mt-1 rounded bg-surface-subtle p-1.5 overflow-auto whitespace-pre text-xs text-muted">{row.rawLine}</pre></li>)}</ul></details>}
      </section>}
      {transactions.length > 0 && (
        <div className="space-y-3">
          <section className="panel sticky top-0 z-20 p-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <div className="flex min-w-0 items-center gap-2 text-ink-secondary">
                  <FileText className="h-4 w-4 shrink-0 text-muted" />
                  <span className="max-w-64 truncate font-semibold" title={fileName}>{fileName}</span>
                </div>
                <span className="text-muted">
                  Celkem <strong className="tabular-nums text-ink">{transactions.length}</strong> plateb
                </span>
                <span className="text-muted">
                  Objem <strong className="tabular-nums text-ink">{formatCurrency(summary.totalAmountCents / 100)}</strong>
                </span>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={reset}
                  disabled={isCommitting}
                  className="inline-flex items-center gap-2 rounded-lg border border-rule-strong bg-surface px-3 py-2 text-xs font-semibold text-ink-secondary hover:bg-surface-subtle disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Vybrat jiný soubor
                </button>
                <button
                  type="button"
                  onClick={() => void commitStatement()}
                  disabled={isCommitting || Boolean(importOutcome) || transactions.every(row=>row.isDuplicate)}
                  className="inline-flex items-center justify-center gap-2 rounded-control bg-primary px-4 py-2 text-sm font-medium text-on-solid hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {isCommitting && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                  Zaúčtovat výpis ({transactions.length} plateb)
                </button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-rule pt-3">
              <button type="button" aria-pressed={activeFilter === 'all'} onClick={() => setActiveFilter('all')} className={filterButtonClass('all')}>
                Všechny ({transactions.length})
              </button>
              <button type="button" aria-pressed={activeFilter === 'matched'} onClick={() => setActiveFilter('matched')} className={filterButtonClass('matched')}>
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Spárováno ({summary.matched})
              </button>
              <button type="button" aria-pressed={activeFilter === 'unmatched'} onClick={() => setActiveFilter('unmatched')} className={filterButtonClass('unmatched')}>
                <AlertCircle className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                K dořešení ({summary.unmatched})
              </button>
              <span className="ml-auto hidden text-xs text-muted lg:inline">
                V náhledu se platby neupravují ani ručně nepárují.
              </span>
            </div>
          </section>

          <div className="panel max-h-[65vh] overflow-auto overscroll-contain">
            <table className="data-table min-w-[70rem] w-full border-collapse text-sm">
              <thead className="sticky top-0 z-10 bg-surface-subtle text-left text-xs font-semibold text-muted shadow-card">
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
              <tbody className="divide-y divide-rule">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-sm text-muted">
                      V tomto filtru nejsou žádné platby.
                    </td>
                  </tr>
                ) : filteredTransactions.map((transaction, index) => (
                  <tr key={`${transaction.date}-${transaction.vs}-${transaction.amount}-${index}`} className="hover:bg-surface-subtle/70">
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-ink-secondary">{formatGpcDate(transaction.date)}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <div className="tabular-nums font-medium text-ink-secondary">{transaction.counterAccount || '—'}</div>
                      {transaction.counterAccountName && (
                        <div className="mt-0.5 max-w-[13.75rem] truncate text-xs text-muted" title={transaction.counterAccountName}>
                          {transaction.counterAccountName}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums font-semibold text-ink">{transaction.vs || '—'}</td>
                    <td className="px-3 py-2 text-ink-secondary">
                      <div className="max-w-[15rem] truncate" title={transaction.message ?? undefined}>
                        {transaction.message || '—'}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-ink-secondary">
                      <div className="max-w-[13.75rem] truncate" title={transaction.customerName ?? undefined}>
                        {transaction.customerName || '—'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums font-bold text-ink">{formatCurrency(transaction.amount)}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {transaction.isDuplicate ? <span className="text-ink-secondary">Již importováno</span> : transaction.status === 'MATCHED' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">
                          <CheckCircle2 className="h-3 w-3" /> Ověřená shoda
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning">
                          <AlertCircle className="h-3 w-3" /> Ruční kontrola
                        </span>
                      )}
                      {transaction.matchWarning&&<p className="mt-1 text-danger">{transaction.matchWarning}</p>}
                      <details className="mt-1 text-xs"><summary>Bankovní zdroj a zaokrouhlení</summary><p>Zdroj: {transaction.sourceAmountHellers} haléřů; rozdíl: {transaction.roundingDeltaHellers} haléřů</p><pre className="overflow-auto max-w-sm whitespace-pre">{transaction.rawLine}</pre></details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {importOutcome && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-xs">
          <div role="dialog" aria-modal="true" aria-labelledby="bank-import-result-title" className="w-full max-w-xl rounded-2xl border border-rule bg-surface p-4 shadow-popover sm:p-4">
            <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <h3 id="bank-import-result-title" className="text-sm font-semibold text-ink">Výpis byl úspěšně zpracován</h3>
            <p className="mt-2 text-sm leading-6 text-ink-secondary">
              Celkem načteno <strong className="text-ink">{importOutcome.statementTotal}</strong> transakcí. Zkontrolujte níže stav zpracování.
            </p>

            <div className="stat-grid mt-5 grid-cols-1 border-y border-rule sm:grid-cols-3">
              <div className="stat-item">
                <div className="tabular-nums text-2xl font-bold text-success">{importOutcome.matched}</div>
                <div className="mt-1 text-xs font-bold text-success">Nově zapsáno</div>
                <p className="mt-2 text-xs leading-5 text-success">Úspěšně spárováno a zaúčtováno.</p>
              </div>
              <div className="stat-item">
                <div className="tabular-nums text-2xl font-bold text-warning">{importOutcome.unmatched}</div>
                <div className="mt-1 text-xs font-bold text-warning">K dořešení</div>
                <p className="mt-2 text-xs leading-5 text-warning">Nezařazené platby čekají na ruční přiřazení.</p>
              </div>
              <div className="stat-item">
                <div className="tabular-nums text-2xl font-bold text-ink-secondary">{importOutcome.duplicates}</div>
                <div className="mt-1 text-xs font-bold text-ink-secondary">Duplicity</div>
                <p className="mt-2 text-xs leading-5 text-ink-secondary">Již existují v databázi, bezpečně přeskočeno.</p>
              </div>
            </div>

            <div className="mt-7 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {importOutcome.unmatched > 0 && (
                <button
                  type="button"
                  onClick={() => navigateAfterImport('dashboard')}
                  className="rounded-lg border border-rule-strong bg-surface px-4 py-1.5 text-sm font-semibold text-ink-secondary hover:bg-surface-subtle"
                >
                  Zpět na přehled
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateAfterImport(importOutcome.unmatched > 0 ? 'payments' : 'dashboard')}
                className="rounded-control bg-primary px-4 py-2 text-sm font-medium text-on-solid hover:bg-primary-hover"
              >
                {importOutcome.unmatched > 0 ? `Přejít k dořešení (${formatPaymentCount(importOutcome.unmatched)})` : 'Přejít na přehled'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
