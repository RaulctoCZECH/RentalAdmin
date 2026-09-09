import React, { useState, useRef } from 'react';
import Papa from 'papaparse';
import {
  Upload,
  CheckCircle2,
  RefreshCw,
  FileSpreadsheet
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { BankTransaction } from '../../types';
import { evaluateTransactionPairing } from '../../utils/pairingEngine';

export const BankImportView: React.FC = () => {
  const {
    transactions,
    customers,
    devices,
    schedules,
    formatCurrency,
    importBankTransactions,
    setCurrentView
  } = useApp();

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [importSummary, setImportSummary] = useState<{
    total: number;
    matched: number;
    needsReview: number;
    unassigned: number;
    totalAmount: number;
  } | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Check if a transaction is duplicate with existing transactions in state
  const isTransactionDuplicate = (p: Partial<BankTransaction>): boolean => {
    return transactions.some(
      (tx) =>
        (p.vs && tx.vs === p.vs && Math.round(tx.amount || 0) === Math.round(p.amount || 0) && tx.date === p.date)
    );
  };

  const handleFile = (file: File) => {
    setIsProcessing(true);
    
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const buffer = e.target?.result as ArrayBuffer;
        let text = new TextDecoder('windows-1250').decode(buffer);
        
        // Basic heuristic: if it looks like UTF-8 instead of windows-1250
        if (text.includes('FFFD')) {
          text = new TextDecoder('utf-8').decode(buffer);
        }
        
        processCSVText(text);
      } catch (err) {
        console.error(err);
        setIsProcessing(false);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const processCSVText = (csvText: string) => {
    // Air Bank CSV parsing with PapaParse
    
    // First, find the header row by looking for "Datum" or "Částka"
    const lines = csvText.split(/\r?\n/);
    let headerIdx = 0;
    for (let i = 0; i < Math.min(lines.length, 20); i++) {
      const lineLower = lines[i].toLowerCase();
      if (lineLower.includes('datum') || lineLower.includes('částka') || lineLower.includes('castka')) {
        headerIdx = i;
        break;
      }
    }
    
    const csvToParse = lines.slice(headerIdx).join('\n');
    
    Papa.parse(csvToParse, {
      header: true,
      delimiter: ';',
      skipEmptyLines: true,
      complete: (results) => {
        const newTxList: BankTransaction[] = [];
        
        results.data.forEach((row: any, index: number) => {
          // Normalize header keys (trim whitespace and quotes)
          const cleanRow: Record<string, string> = {};
          for (const key in row) {
            if (Object.prototype.hasOwnProperty.call(row, key)) {
              const cleanKey = key.replace(/^"|"$/g, '').trim();
              cleanRow[cleanKey] = String(row[key]).replace(/^"|"$/g, '').trim();
            }
          }
          
          const getVal = (keywords: string[]) => {
            const key = Object.keys(cleanRow).find(k => 
              keywords.some(kw => k.toLowerCase().includes(kw.toLowerCase()))
            );
            return key ? cleanRow[key] : '';
          };
          
          const rawAmount = getVal(['částka v měně účtu', 'castka v mene uctu', 'částka', 'castka']);
          const cleanAmount = parseFloat(rawAmount.replace(/\s+/g, '').replace(',', '.'));
          
          if (isNaN(cleanAmount) || cleanAmount <= 0) {
            return; // Skip invalid amounts or outgoing payments
          }
          
          let parsedDate = new Date().toISOString().split('T')[0];
          const dateStr = getVal(['datum provedení', 'datum zaúčtování', 'datum']);
          if (dateStr) {
            const parts = dateStr.split(/[. -]/);
            if (parts.length === 3) {
              const d = parts[0].padStart(2, '0');
              const m = parts[1].padStart(2, '0');
              let y = parts[2];
              if (y.length === 2) y = '20' + y;
              parsedDate = `${y}-${m}-${d}`;
            }
          }
          
          const counterAccountNum = getVal(['číslo protiúčtu', 'cislo protiuctu']);
          const bankCode = getVal(['kód banky protistrany', 'kod banky protistrany']);
          const counterAccount = bankCode ? `${counterAccountNum}/${bankCode}` : counterAccountNum;
          
          const counterAccountName = getVal(['název protistrany', 'jméno majitele účtu', 'nazev protistrany']);
          
          let vs = getVal(['variabilní symbol', 'variabilni symbol']);
          vs = vs.replace(/^0+/, '').trim(); // Trim leading zeros and spaces
          
          const message = getVal(['zpráva pro příjemce', 'poznámka k úhradě', 'zprava pro prijemce']);
          const txIdRaw = getVal(['identifikátor transakce', 'id pohybu']);
          const txId = txIdRaw ? `TX-${txIdRaw}` : `TX-IMP-${Date.now()}-${index}`;
          
          newTxList.push({
            id: txId,
            date: parsedDate,
            amount: cleanAmount,
            counterAccount,
            counterAccountName,
            vs,
            message,
            status: 'unassigned',
            paymentType: 'bank',
            allocations: []
          });
        });
        
        const nonDuplicateRows = newTxList.filter((p) => !isTransactionDuplicate(p));
        
        let matchedCount = 0;
        let needsReviewCount = 0;
        let unassignedCount = 0;
        let totalAmt = 0;
        
        nonDuplicateRows.forEach(tx => {
           totalAmt += tx.amount;
           const evalRes = evaluateTransactionPairing(tx, customers, devices, schedules);
           
           if (evalRes.status === 'paired') {
             matchedCount++;
           } else if (evalRes.status === 'partially_allocated') {
             needsReviewCount++;
           } else if (evalRes.topCandidate) {
             needsReviewCount++;
           } else {
             unassignedCount++;
           }
        });

        setImportSummary({
          total: nonDuplicateRows.length,
          matched: matchedCount,
          needsReview: needsReviewCount,
          unassigned: unassignedCount,
          totalAmount: totalAmt
        });

        importBankTransactions(nonDuplicateRows);
        setIsProcessing(false);
      }
    });
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto mt-8">
      {/* HEADER */}
      <div>
        <h2 className="text-xl font-bold text-slate-900">Import bankovních transakcí</h2>
        <p className="text-sm text-slate-500 mt-1">
          Nahrajte bankovní výpis pro automatické spárování úhrad s předpisy.
        </p>
      </div>

      {isProcessing ? (
        <div className="flex flex-col items-center justify-center p-16 border-2 border-slate-200 border-dashed rounded-xl bg-slate-50">
          <RefreshCw className="w-10 h-10 text-blue-500 animate-spin mb-4" />
          <h3 className="text-lg font-semibold text-slate-700">Zpracovávám a páruji platby...</h3>
          <p className="text-sm text-slate-500 mt-2">To může chvíli trvat v závislosti na velikosti výpisu.</p>
        </div>
      ) : importSummary ? (
        <div className="bg-white p-8 rounded-xl border-2 border-emerald-500 text-center shadow-lg">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 mb-1">
            Import byl úspěšně dokončen
          </h3>
          <p className="text-sm text-slate-500 mb-6">
            Záznamy byly zpracovány a automaticky spárované platby zaúčtovány.
          </p>
          
          <div className="flex flex-wrap items-center justify-center gap-4 bg-emerald-50/50 p-4 rounded-lg border border-emerald-100 text-sm mb-8">
            <div className="flex flex-col">
              <span className="text-slate-500 text-xs uppercase tracking-wider font-semibold">Načteno plateb</span>
              <span className="font-mono font-bold text-slate-900 text-lg">{importSummary.total}</span>
            </div>
            <div className="w-px h-8 bg-emerald-200 hidden sm:block"></div>
            <div className="flex flex-col">
              <span className="text-slate-500 text-xs uppercase tracking-wider font-semibold">Automaticky spárováno</span>
              <span className="font-mono font-bold text-emerald-600 text-lg">{importSummary.matched}</span>
            </div>
            <div className="w-px h-8 bg-emerald-200 hidden sm:block"></div>
            <div className="flex flex-col">
              <span className="text-slate-500 text-xs uppercase tracking-wider font-semibold">K dořešení / k potvrzení</span>
              <span className="font-mono font-bold text-amber-600 text-lg">{importSummary.needsReview + importSummary.unassigned}</span>
            </div>
            <div className="w-px h-8 bg-emerald-200 hidden sm:block"></div>
            <div className="flex flex-col">
              <span className="text-slate-500 text-xs uppercase tracking-wider font-semibold">Celkový objem</span>
              <span className="font-mono font-bold text-slate-900 text-lg">{formatCurrency(importSummary.totalAmount)}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => { sessionStorage.setItem('paymentsTab', 'pending'); setCurrentView('payments'); }}
              className="px-6 py-2.5 text-white font-medium bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors shadow-sm"
            >
              Přejít do plateb k vyřízení
            </button>
            <button
              onClick={() => setImportSummary(null)}
              className="px-6 py-2.5 text-slate-600 font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Nahrát další výpis
            </button>
          </div>
        </div>
      ) : (
        <div 
          className="border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/50 p-10 text-center hover:bg-slate-50 hover:border-blue-400 cursor-pointer transition-colors group"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <input 
            type="file" 
            accept=".csv" 
            className="hidden" 
            ref={fileInputRef}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleFile(e.target.files[0]);
              }
            }}
          />
          <div className="w-16 h-16 bg-white shadow-sm border border-slate-200 text-slate-600 rounded-full flex items-center justify-center mx-auto mb-4 group-hover:text-blue-500 group-hover:border-blue-200 transition-colors">
            <Upload className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-semibold text-slate-900 mb-2">Přetáhněte sem CSV výpis z Air Bank nebo klikněte pro výběr souboru</h3>
          <p className="text-sm text-slate-500">
            Podporovaný formát: .csv
          </p>
        </div>
      )}
    </div>
  );
};
