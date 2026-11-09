import { ErrorState } from '../ui/AsyncState';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { X, FileText, Upload, Trash2, Download, AlertTriangle, Link2 } from 'lucide-react';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { apiClient, ApiDocument } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { FileDropzone, AttachedDocument, formatFileSize } from '../common/FileDropzone';
import { DocumentType, Rental } from '../../types';

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  contract: 'Smlouva',
  handover_protocol: 'Předávací protokol',
  return_protocol: 'Vratkový protokol',
  purchase_agreement: 'Kupní smlouva / Odkup',
  other: 'Ostatní',
};

export const formatDocumentType = (type?: string): string =>
  (type && DOCUMENT_TYPE_LABELS[type]) || 'Dokument';

export const describeRental = (rental: Rental): string => {
  const device = rental.equipmentName || `Pronájem ${rental.id.slice(0, 8)}`;
  const code = rental.equipmentInternalCode ? ` (${rental.equipmentInternalCode})` : '';
  const formatDate = (d: string | null) => d ? new Date(d).toLocaleDateString('cs-CZ') : 'dosud';
  const range = ` [${formatDate(rental.startDate)} – ${formatDate(rental.endDate || rental.returnedAt)}]`;
  return `${device}${code}${range}${rental.status === 'active' ? '' : ' – ukončený pronájem'}`;
};

interface CustomerDocumentsModalProps {
  customerId: string;
  customerName: string;
  rentals: Rental[];
  isOpen: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

export const CustomerDocumentsModal: React.FC<CustomerDocumentsModalProps> = ({
  customerId,
  customerName,
  rentals,
  isOpen,
  onClose,
  onChanged,
}) => {
  const { addToast } = useApp();
  const [documents, setDocuments] = useState<ApiDocument[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [docCategory, setDocCategory] = useState<DocumentType>('contract');
  const [uploadRentalId, setUploadRentalId] = useState('');
  const [isUploading, setIsUploading] = useState(false);

  const [typeFilter, setTypeFilter] = useState('all');
  const [rentalFilter, setRentalFilter] = useState('all');

  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  const rentalById = useMemo(() => new Map(rentals.map((r) => [r.id, r])), [rentals]);

  const loadDocuments = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      setDocuments((await apiClient.documents.getByCustomer(customerId)) || []);
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    if (!isOpen) return;
    setAttachedDocs([]);
    setDocCategory('contract');
    setUploadRentalId('');
    setTypeFilter('all');
    setRentalFilter('all');
    setDeletingDocId(null);
    loadDocuments();
  }, [isOpen, loadDocuments]);

  const visibleDocuments = useMemo(() => {
    return documents
      .filter((d) => typeFilter === 'all' || d.documentType === typeFilter)
      .filter((d) => {
        if (rentalFilter === 'all') return true;
        if (rentalFilter === 'none') return !d.rentalId;
        return d.rentalId === rentalFilter;
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [documents, typeFilter, rentalFilter]);

  const handleAddFile = (file: File, category: DocumentType) => {
    setAttachedDocs((prev) => [
      ...prev,
      {
        id: `DOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        size: formatFileSize(file.size),
        category,
        file,
      },
    ]);
  };

  const readAsDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(file);
    });

  const handleUpload = async () => {
    if (attachedDocs.length === 0 || isUploading) return;
    setIsUploading(true);
    let uploaded = 0;
    const failed: AttachedDocument[] = [];
    for (const doc of attachedDocs) {
      if (!doc.file) continue;
      try {
        await apiClient.documents.create({
          customerId,
          rentalId: uploadRentalId || null,
          fileName: doc.name,
          mimeType: doc.file.type,
          fileSizeBytes: doc.file.size,
          fileUrl: await readAsDataUrl(doc.file),
          documentType: doc.category,
        });
        uploaded += 1;
      } catch {
        failed.push(doc);
      }
    }
    setAttachedDocs(failed);
    if (uploaded > 0) {
      confirmClose.markClean();
      addToast(uploaded === 1 ? 'Dokument byl nahrán.' : `Nahráno dokumentů: ${uploaded}.`, 'success');
      onChanged?.();
      await loadDocuments();
    }
    if (failed.length > 0) addToast(`Nepodařilo se nahrát dokumentů: ${failed.length}.`, 'error');
    setIsUploading(false);
  };

  const confirmDelete = async (id: string) => {
    setIsDeleting(true);
    try {
      await apiClient.documents.delete(id);
      setDocuments((docs) => docs.filter((d) => d.id !== id));
      setDeletingDocId(null);
      addToast('Dokument byl smazán', 'success');
      onChanged?.();
    } catch {
      addToast('Nepodařilo se smazat dokument', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  if (!isOpen) return null;

  const selectClass = 'h-8 px-2 bg-white border border-slate-300 rounded text-xs text-slate-700 focus:border-blue-500 focus:outline-hidden';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div ref={modalRef} role="dialog" aria-label="Dokumenty zákazníka" aria-modal="true" className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-6xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] my-auto animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between px-4 py-2 border-b border-slate-100 bg-slate-50 shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-primary" />
              Správa dokumentů
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Zákazník: <strong className="text-slate-700">{customerName}</strong></p>
          </div>
          <button
            type="button"
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-3 min-h-0 text-xs">
          <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-3 space-y-2">
            <div className="flex justify-between items-center">
              <h3 className="font-semibold text-slate-800 text-xs flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-primary" />
                Nahrát nové dokumenty
              </h3>
              <span className="text-xs text-slate-500">PDF, obrázky</span>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-slate-500" /> Vazba na pronájem / zařízení
              </label>
              <select
                value={uploadRentalId}
                onChange={(e) => setUploadRentalId(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden"
              >
                <option value="">Bez vazby (obecný dokument zákazníka)</option>
                {rentals.map((r) => (
                  <option key={r.id} value={r.id}>{describeRental(r)}</option>
                ))}
              </select>
            </div>

            <FileDropzone
                variant="compact"
              files={attachedDocs}
              onAddFile={handleAddFile}
              onRemoveFile={(index) => setAttachedDocs((prev) => prev.filter((_, i) => i !== index))}
              onUpdateCategory={(index, category) =>
                setAttachedDocs((prev) => prev.map((d, i) => (i === index ? { ...d, category } : d)))
              }
              category={docCategory}
              onCategoryChange={setDocCategory}
              accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.avif"
              maxSizeMb={10}
              label="Nahrát soubor (PDF, obrázky)"
              formatHint="PDF, obrázky (max. 10 MB)"
              disabled={isUploading}
            />

            {attachedDocs.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleUpload}
                  disabled={isUploading}
                  className="px-4 py-2 text-xs font-semibold text-white bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {isUploading ? 'Nahrávám...' : attachedDocs.length > 1 ? `Nahrát dokumenty (${attachedDocs.length})` : 'Nahrát dokument'}
                </button>
              </div>
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="font-semibold text-slate-800 text-xs">
                Dokumenty zákazníka ({visibleDocuments.length}{visibleDocuments.length !== documents.length ? ` z ${documents.length}` : ''})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Filtrovat podle kategorie" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={selectClass}>
                  <option value="all">Všechny kategorie</option>
                  {Object.entries(DOCUMENT_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                <select aria-label="Filtrovat podle pronájmu" value={rentalFilter} onChange={(e) => setRentalFilter(e.target.value)} className={`${selectClass} max-w-64`}>
                  <option value="all">Všechny pronájmy</option>
                  <option value="none">Bez vazby na pronájem</option>
                  {rentals.map((r) => (
                    <option key={r.id} value={r.id}>{describeRental(r)}</option>
                  ))}
                </select>
              </div>
            </div>

            {loadError ? <ErrorState message="Dokumenty se nepodařilo načíst." onRetry={() => void loadDocuments()} /> : isLoading ? (
              <div className="text-center p-4 text-slate-500 text-sm">Načítám dokumenty...</div>
            ) : visibleDocuments.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded p-4 flex flex-col items-center justify-center text-slate-500 bg-slate-50/50">
                <FileText className="w-8 h-8 mb-2 opacity-30 text-slate-400" />
                <p className="text-xs font-medium text-slate-600">
                  {documents.length === 0 ? 'Zákazník zatím nemá žádné dokumenty.' : 'Filtru neodpovídá žádný dokument.'}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {visibleDocuments.map((doc) => {
                  const rental = doc.rentalId ? rentalById.get(doc.rentalId) : undefined;
                  return (
                    <li key={doc.id} className="flex items-center justify-between py-1.5 px-2 hover:bg-slate-50/70 transition-colors">
                      {deletingDocId === doc.id ? (
                        <div className="w-full flex items-center justify-between bg-rose-50/80 p-2 rounded border border-rose-200">
                          <div className="flex items-center gap-2 text-rose-800 text-xs font-semibold pl-1">
                            <AlertTriangle className="w-4 h-4 text-rose-600" />
                            Opravdu smazat „{doc.fileName}“?
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button type="button" onClick={() => setDeletingDocId(null)} disabled={isDeleting} className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors">
                              Zrušit
                            </button>
                            <button type="button" onClick={() => confirmDelete(doc.id)} disabled={isDeleting} className="px-3 py-1.5 text-xs font-semibold text-white bg-destructive rounded hover:bg-destructive-hover transition-colors">
                              {isDeleting ? 'Mažu...' : 'Ano, smazat'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 text-xs truncate" title={doc.fileName}>{doc.fileName}</p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-0.5">
                                <span className="font-medium text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">{formatDocumentType(doc.documentType)}</span>
                                {rental ? (
                                  <span className="font-medium text-blue-800 bg-blue-50 border border-blue-100 px-1.5 py-0.5 rounded truncate max-w-[28rem]" title={describeRental(rental)}>
                                    {describeRental(rental)}
                                  </span>
                                ) : doc.rentalId ? (
                                  <span className="font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">Archivovaný pronájem</span>
                                ) : (
                                  <span className="text-slate-400">Bez vazby</span>
                                )}
                                {doc.fileSizeBytes ? <span className="font-mono tabular-nums">{formatFileSize(doc.fileSizeBytes)}</span> : null}
                                <span className="font-mono tabular-nums">{new Date(doc.createdAt).toLocaleDateString('cs-CZ')}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0 ml-4">
                            <a
                              href={doc.fileUrl}
                              download={doc.fileName}
                              className="p-1.5 text-slate-500 hover:text-primary hover:bg-blue-50 rounded transition-colors"
                              title="Stáhnout dokument"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => setDeletingDocId(doc.id)}
                              className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                              title="Smazat dokument"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex justify-end shrink-0">
          <button type="button" onClick={confirmClose} className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-semibold text-xs rounded hover:bg-slate-50 transition-colors cursor-pointer">
            Zavřít
          </button>
        </div>
      </div>
    </div>
  );
};
