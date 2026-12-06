import { TablePagination } from '../common/TablePagination';
import { Spinner } from '../ui/Spinner';
import { useCan } from '../../context/AuthContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2, Copy,
  FileText,
  Info,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { ApiError, apiClient } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { setFormDirty } from '../../hooks/dirtyRegistry';
import { useFocusTrap, useOnEscape } from '../../hooks/useDismiss';
import type { GpcCommitResult, GpcPreviewTransaction, GpcStatementPreview } from '../../types';
import { czechCount, formatDate } from '../../utils/formatters';
import './bank-import.css';

type PreviewFilter = 'all' | 'matched' | 'unmatched';

interface ImportOutcome extends GpcCommitResult {
  statementTotal: number;
  refreshFailed: boolean;
}

function formatPaymentCount(value: number): string {
  return czechCount(value, 'platba', 'platby', 'plateb');
}

function readGpcFile(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      return new TextDecoder('windows-1250').decode(buffer);
    }
  });
}

export const BankImportView: React.FC = () => {
  const mayCommit = useCan()('gpc.commit');
  const { formatCurrency, refreshFinanceData, setCurrentView } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [fileName, setFileName] = useState('');
  const [transactions, setTransactions] = useState<GpcPreviewTransaction[]>([]);
  const [activeFilter, setActiveFilter] = useState<PreviewFilter>('all');
  const [previewPage, setPreviewPage] = useState(1);
  const previewTableRef = useRef<HTMLDivElement>(null);
  const previewPageSize = 50;
  const changePreviewFilter = (filter: PreviewFilter) => {
    setActiveFilter(filter);
    setPreviewPage(1);
    if (previewTableRef.current) previewTableRef.current.scrollTop = 0;
  };
  const [isParsing, setIsParsing] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stalePreviewError, setStalePreviewError] = useState(false);
  const [importOutcome, setImportOutcome] = useState<ImportOutcome | null>(null);
  const [statementInfo, setStatementInfo] = useState<GpcStatementPreview | null>(null);
  const rawContentRef = useRef<string | null>(null);
  const dirtyFormId = useRef(Symbol('bank-import'));
  const hasUnsavedImportWork = (transactions.length > 0 && !importOutcome) || isCommitting;
  useFocusTrap(dialogRef, Boolean(importOutcome));

  useEffect(() => {
    setFormDirty(dirtyFormId.current, hasUnsavedImportWork);
    if (!hasUnsavedImportWork) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedImportWork]);

  useEffect(() => () => {
    setFormDirty(dirtyFormId.current, false);
  }, []);

  useEffect(() => {
    if (transactions.length > 0) previewRef.current?.focus();
  }, [transactions]);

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
    changePreviewFilter('all');
    setError(null);
    setStalePreviewError(false);
    setImportOutcome(null);
    setStatementInfo(null);
    rawContentRef.current = null;
    if (inputRef.current) inputRef.current.value = '';
    requestAnimationFrame(() => pickerRef.current?.focus());
  };

  const runPreview = async (content: string) => {
    setIsParsing(true);
    setError(null);
    setStalePreviewError(false);
    changePreviewFilter('all');
    setImportOutcome(null);
    try {
      const response = await apiClient.bank.previewGpc(content);
      setStatementInfo(response);
      setTransactions(response.payments);
      if (response.payments.length === 0) {
        setError('Výpis neobsahuje žádné příchozí platby k zaúčtování.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Soubor se nepodařilo načíst.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleFile = async (file: File) => {
    if (isParsing) return;
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (extension !== 'gpc' && extension !== 'txt') {
      setError('Vyberte soubor s příponou .gpc nebo .txt.');
      return;
    }

    setTransactions([]);
    setFileName(file.name);
    setStatementInfo(null);
    rawContentRef.current = null;
    try {
      const content = await readGpcFile(file);
      rawContentRef.current = content;
      await runPreview(content);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Soubor se nepodařilo načíst.');
      setIsParsing(false);
    } finally {
      requestAnimationFrame(() => pickerRef.current?.focus());
    }
  };

  const refreshPreviewFromRaw = async () => {
    if (!rawContentRef.current || isParsing || isCommitting) return;
    await runPreview(rawContentRef.current);
  };

  const newTransactionsCount = useMemo(
    () => transactions.filter(row => !row.isDuplicate).length,
    [transactions],
  );

  const commitStatement = async () => {
    if (!mayCommit || transactions.length === 0 || isCommitting || importOutcome || newTransactionsCount === 0) return;
    setIsCommitting(true);
    setError(null);
    setStalePreviewError(false);
    try {
      const aggregated = {
        committed: 0,
        matched: 0,
        unmatched: 0,
        duplicates: 0,
        results: [] as ImportOutcome['results'],
      };
      for (let offset = 0; offset < transactions.length; offset += 500) {
        const chunkResult = await apiClient.bank.commitGpc(transactions.slice(offset, offset + 500));
        aggregated.committed += chunkResult.committed;
        aggregated.matched += chunkResult.matched;
        aggregated.unmatched += chunkResult.unmatched;
        aggregated.duplicates += chunkResult.duplicates;
        aggregated.results.push(...chunkResult.results);
      }
      const result = aggregated;
      let refreshFailed = false;
      try {
        await refreshFinanceData();
      } catch {
        // Commit už proběhl; selhání refresh nesmí vypadat jako selhání účetní operace.
        refreshFailed = true;
      }

      setImportOutcome({
        ...result,
        statementTotal: transactions.length,
        refreshFailed,
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Platby se nepodařilo zaúčtovat.';
      setStalePreviewError(cause instanceof ApiError && cause.status === 409 && Boolean(rawContentRef.current));
      setError(message);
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

  const onDrop = (event: React.DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files.item(0);
    if (file) void handleFile(file);
  };

  return (
    <div className="workspace-page">
      <div className="page-heading">
        <h2 className="page-title workspace-heading-mirror">Import bankovního výpisu</h2>
      </div>

      <ol aria-label="Postup importu" className="grid gap-3 border-b border-rule pb-4 text-sm sm:grid-cols-3">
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
        <>
          <input
            ref={inputRef}
            type="file"
            accept=".gpc,.txt,text/plain"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.item(0);
              event.target.value = '';
              if (file) void handleFile(file);
            }}
          />
          <button
            ref={pickerRef}
            type="button"
            aria-label="Vybrat GPC bankovní výpis"
            aria-describedby="import-file-formats"
            aria-busy={isParsing}
            disabled={isParsing}
            onClick={() => inputRef.current?.click()}
            onDragEnter={event => { event.preventDefault(); if (!isParsing) setIsDragging(true); }}
            onDragOver={event => event.preventDefault()}
            onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setIsDragging(false); }}
            onDrop={onDrop}
            className={`w-full min-h-[15.5rem] flex flex-col items-center justify-center cursor-pointer rounded-panel border border-dashed import-dropzone text-center disabled:cursor-wait ${
              isDragging
                ? 'border-primary bg-primary-soft'
                : 'border-rule-strong bg-surface enabled:hover:border-primary enabled:hover:bg-surface-subtle'
            }`}
          >
            <span className="pointer-events-none mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-control bg-primary-soft text-primary-ink" aria-hidden="true">
              {isParsing ? <Spinner className="size-7" /> : <Upload className="h-7 w-7" />}
            </span>
            <span className="pointer-events-none block whitespace-normal font-semibold text-ink">
              {isParsing ? 'Kontroluji bankovní výpis…' : 'Přetáhněte sem GPC soubor nebo klikněte pro výběr'}
            </span>
            <span id="import-file-formats" className="pointer-events-none mt-2 block whitespace-normal text-sm text-muted">Podporované formáty: .gpc, .txt</span>
          </button>
        </>
      )}

      {error && transactions.length === 0 && (
        <div className="flex items-start gap-3 rounded-control border border-danger-border bg-danger-soft p-4 text-sm text-danger" role="alert">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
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
          <section ref={previewRef} tabIndex={-1} aria-label="Kontrola a zaúčtování plateb" className="panel p-4 lg:sticky lg:top-0 lg:z-20">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <div className="flex min-w-0 items-center gap-2 text-ink-secondary">
                  <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                  <span className="max-w-64 truncate font-semibold" title={fileName}>{fileName}</span>
                </div>
                <span className="text-muted">
                  Celkem <strong className="tabular-nums text-ink">{formatPaymentCount(transactions.length)}</strong>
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
                  className="inline-flex h-8 min-h-8 items-center gap-1.5 rounded-control border border-rule-strong bg-surface px-3 text-xs font-semibold text-ink-secondary hover:bg-surface-subtle disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Vybrat jiný soubor
                </button>
                {mayCommit && <button
                  type="button"
                  onClick={() => void commitStatement()}
                  disabled={isCommitting || Boolean(importOutcome) || newTransactionsCount === 0}
                  className="inline-flex h-8 min-h-8 items-center justify-center gap-1.5 rounded-control bg-primary px-3.5 text-xs font-semibold text-on-solid hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {isCommitting && <Spinner className="size-3.5" />}
                  {isCommitting ? 'Zaúčtovávám výpis…' : `Zaúčtovat výpis (${formatPaymentCount(newTransactionsCount)})`}
                </button>}
              </div>
            </div>
            {!mayCommit && (
              <p role="status" className="mt-3 flex items-center gap-2 rounded-control border border-rule bg-surface-subtle px-3 py-2 text-xs text-ink-secondary">
                <Info className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <span>Vaše role má oprávnění pouze k náhledu GPC. Pro zaúčtování plateb je nutné oprávnění „Zaúčtovat GPC“.</span>
              </p>
            )}
            {error && (
              <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger">
                <span>{error}</span>
                {stalePreviewError && rawContentRef.current && (
                  <button
                    type="button"
                    disabled={isParsing || isCommitting}
                    onClick={() => void refreshPreviewFromRaw()}
                    className="inline-flex items-center gap-1.5 rounded-control border border-danger-border bg-surface px-2.5 py-1 text-xs font-semibold text-danger hover:bg-surface-subtle disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Obnovit náhled
                  </button>
                )}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3">
              <div className="customer-ledger-segments" role="group" aria-label="Filtrovat platby ve výpisu">
                <button type="button" aria-pressed={activeFilter === 'all'} onClick={() => changePreviewFilter('all')}>
                  Všechny <span>{transactions.length}</span>
                </button>
                <button type="button" aria-pressed={activeFilter === 'matched'} onClick={() => changePreviewFilter('matched')}>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Spárováno <span>{summary.matched}</span>
                </button>
                <button type="button" aria-pressed={activeFilter === 'unmatched'} onClick={() => changePreviewFilter('unmatched')}>
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  K dořešení <span>{summary.unmatched}</span>
                </button>
              </div>
            </div>
          </section>

          <div ref={previewTableRef} role="region" aria-label="Náhled plateb ve výpisu" tabIndex={0} className="panel max-h-[65dvh] overflow-auto overscroll-contain">
            <table role="table" className="data-table bank-import-table min-w-[70rem] w-full border-collapse text-sm">
              <thead role="rowgroup" className="sticky top-0 z-10 bg-surface-subtle text-left text-xs font-semibold text-muted shadow-card">
                <tr role="row">
                  <th className="whitespace-nowrap px-3 py-2">Datum</th>
                  <th className="px-3 py-2">Protiúčet &amp; majitel</th>
                  <th className="px-3 py-2">VS</th>
                  <th className="px-3 py-2">Zpráva pro příjemce</th>
                  <th className="px-3 py-2">Zákazník</th>
                  <th className="px-3 py-2 text-center">Částka</th>
                  <th className="px-3 py-2 text-center">Stav</th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-rule">
                {filteredTransactions.length === 0 ? (
                  <tr role="row">
                    <td role="cell" colSpan={7} className="px-3 py-10 text-center text-sm text-muted">
                      V tomto filtru nejsou žádné platby.
                    </td>
                  </tr>
                ) : filteredTransactions.slice((previewPage - 1) * previewPageSize, previewPage * previewPageSize).map((transaction, index) => (
                  <tr role="row" key={`${transaction.date}-${transaction.vs}-${transaction.amount}-${(previewPage - 1) * previewPageSize + index}`}>
                    <td role="cell" data-label="Datum" className="whitespace-nowrap px-3 py-1.5 font-medium text-ink-secondary">{formatDate(transaction.date)}</td>
                    <td role="cell" data-label="Protiúčet a majitel" className="whitespace-nowrap px-3 py-1.5">
                      <div className="tabular-nums font-medium text-ink-secondary">{transaction.counterAccount || '-'}</div>
                      {transaction.counterAccountName && (
                        <div className="max-w-[13.75rem] truncate text-xs text-muted leading-tight" title={transaction.counterAccountName}>
                          {transaction.counterAccountName}
                        </div>
                      )}
                    </td>
                    <td role="cell" data-label="VS" className="whitespace-nowrap px-3 py-1.5 tabular-nums font-semibold text-ink">{transaction.vs || '-'}</td>
                    <td role="cell" data-label="Zpráva pro příjemce" className="px-3 py-1.5 text-ink-secondary">
                      <div className="max-w-[15rem] truncate" title={transaction.message ?? undefined}>
                        {transaction.message || '-'}
                      </div>
                    </td>
                    <td role="cell" data-label="Zákazník" className="px-3 py-1.5 text-ink-secondary">
                      <div className="max-w-[13.75rem] truncate" title={transaction.customerName ?? undefined}>
                        {transaction.customerName || '-'}
                      </div>
                    </td>
                    <td role="cell" data-label="Částka" className="whitespace-nowrap px-3 py-1.5 text-center tabular-nums font-semibold text-ink">{formatCurrency(transaction.amount)}</td>
                    <td role="cell" data-label="Stav" className="whitespace-nowrap px-3 py-1.5 text-center">
                      <div className="bank-import-status inline-flex items-center justify-center gap-2">
                        {transaction.isDuplicate ? (
                          <span title="Již importováno" className="ui-status-pill border-rule bg-surface-subtle text-ink-secondary">
                            <Copy className="size-3 shrink-0" aria-hidden="true" /><span>Již importováno</span>
                          </span>
                        ) : transaction.status === 'MATCHED' ? (
                          <span title="Ověřená shoda" className="ui-status-pill bg-success-soft text-success border-success-border/60">
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Ověřená shoda</span>
                          </span>
                        ) : (
                          <span title="Ruční kontrola" className="ui-status-pill bg-warning-soft text-warning border-warning-border/60">
                            <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Ruční kontrola</span>
                          </span>
                        )}
                        <details className="text-xs"><summary className="cursor-pointer text-muted hover:text-ink">Zdroj</summary><p>Zdroj: {transaction.sourceAmountHellers} haléřů; rozdíl: {transaction.roundingDeltaHellers} haléřů</p><pre className="overflow-auto max-w-sm whitespace-pre">{transaction.rawLine}</pre></details>
                      </div>
                      {transaction.matchWarning && <p className="mt-0.5 max-w-56 mx-auto truncate text-danger" title={transaction.matchWarning}>{transaction.matchWarning}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filteredTransactions.length > previewPageSize && <TablePagination
            currentPage={previewPage}
            totalItems={filteredTransactions.length}
            pageSize={previewPageSize}
            onPageChange={page => {
              setPreviewPage(page);
              if (previewTableRef.current) previewTableRef.current.scrollTop = 0;
            }}
            itemLabel="plateb"
          />}
        </div>
      )}

      {importOutcome && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-xs">
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="bank-import-result-title" className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-panel border border-rule bg-surface shadow-popover">
            <div className="flex shrink-0 items-center gap-2.5 border-b border-rule p-4">
              <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
              <h2 id="bank-import-result-title" className="text-sm font-semibold text-ink">Výpis byl úspěšně zpracován</h2>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-3" tabIndex={0} role="region" aria-label="Souhrn importu">
              <p className="text-sm leading-6 text-ink-secondary">
                Celkem načteno <strong className="text-ink">{czechCount(importOutcome.statementTotal, 'transakce', 'transakce', 'transakcí')}</strong>.
              </p>

              <div className="mt-3 grid grid-cols-1 border-y border-rule sm:grid-cols-3">
                <div className="stat-item max-sm:flex max-sm:items-baseline max-sm:gap-2 max-sm:py-2!">
                  <div className="tabular-nums text-2xl font-semibold text-success">{importOutcome.matched}</div>
                  <div className="mt-1 text-xs font-semibold text-success max-sm:text-sm!">Spárované platby</div>
                </div>
                <div className="stat-item max-sm:flex max-sm:items-baseline max-sm:gap-2 max-sm:py-2!">
                  <div className="tabular-nums text-2xl font-semibold text-warning">{importOutcome.unmatched}</div>
                  <div className="mt-1 text-xs font-semibold text-warning max-sm:text-sm!">K dořešení</div>
                </div>
                <div className="stat-item max-sm:flex max-sm:items-baseline max-sm:gap-2 max-sm:py-2!">
                  <div className="tabular-nums text-2xl font-semibold text-ink-secondary">{importOutcome.duplicates}</div>
                  <div className="mt-1 text-xs font-semibold text-ink-secondary max-sm:text-sm!">Duplicity</div>
                </div>
              </div>

              {importOutcome.refreshFailed && (
                <p role="status" className="mt-3 text-sm text-warning">Výpis je uložený. Aktuální přehled se nepodařilo obnovit.</p>
              )}
            </div>
            <div className="flex shrink-0 flex-col gap-2 border-t border-rule p-4 sm:flex-row sm:justify-end">
              {importOutcome.unmatched > 0 && (
                <button
                  type="button"
                  onClick={() => navigateAfterImport('dashboard')}
                  className="rounded-control border border-rule-strong bg-surface px-4 py-1.5 text-sm font-semibold text-ink-secondary hover:bg-surface-subtle"
                >
                  Zpět na přehled
                </button>
              )}
              <button
                type="button"
                data-initial-focus="true"
                onClick={() => navigateAfterImport(importOutcome.unmatched > 0 ? 'payments' : 'dashboard')}
                className="rounded-control bg-primary px-4 py-2 text-sm font-medium text-on-solid hover:bg-primary-hover"
              >
                {importOutcome.unmatched > 0 ? `Přejít k dořešení (${formatPaymentCount(importOutcome.unmatched)})` : 'Přejít na přehled'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
