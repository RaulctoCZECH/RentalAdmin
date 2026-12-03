import { useCan } from '../../context/AuthContext';
import './modal-workspace.css';
import { ErrorState } from '../ui/AsyncState';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, FileText, Upload, Trash2, Download, AlertTriangle, Link2 } from 'lucide-react';
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';
import { apiClient, ApiDocument } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { FileDropzone, AttachedDocument, formatFileSize } from '../common/FileDropzone';
import { DocumentType, Rental } from '../../types';

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  contract: 'Smlouva',
  handover_protocol: 'Předávací protokol',
  return_protocol: 'Protokol o vrácení',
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
  readOnly?: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

export const CustomerDocumentsModal: React.FC<CustomerDocumentsModalProps> = ({
  customerId,
  customerName,
  rentals,
  isOpen,
  readOnly = false,
  onClose,
  onChanged,
}) => {
  const mayWrite = useCan()('organization.manage') && !readOnly;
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
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen, () => attachedDocs.length > 0);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);
  useFocusTrap(modalRef, isOpen);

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
    confirmClose.markDirty();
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

  const removeAttachedFile = (index: number) => {
    setAttachedDocs((previous) => previous.filter((_, i) => i !== index));
    if (attachedDocs.length === 1) confirmClose.markClean();
  };

  const readAsDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(file);
    });

  const handleUpload = async () => {
    if (!mayWrite || attachedDocs.length === 0 || isUploading) return;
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
    if (failed.length === 0) confirmClose.markClean();
    if (uploaded > 0) {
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

  const selectClass = 'w-full min-w-0 h-[2.125rem] px-3 bg-surface border border-rule-strong rounded-control text-xs text-ink focus:border-primary focus:outline-hidden';

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-labelledby="customer-documents-title" aria-modal="true" className="workspace-drawer documents-drawer">
        <div className="dialog-heading flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="customer-documents-title" className="text-base font-semibold text-ink">Správa dokumentů</h2>
              <p className="text-xs text-muted mt-0.5 truncate">{customerName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="dialog-body flex-1 overflow-y-auto space-y-5 min-h-0 text-xs">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-ink text-sm">Dokumenty</h3>
              <span className="px-1.5 py-0.5 rounded-md bg-surface-raised border border-rule text-ink-secondary tabular-nums font-semibold">
                {visibleDocuments.length}{visibleDocuments.length !== documents.length ? ` z ${documents.length}` : ''}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-no-dirty>
              <label className="space-y-1">
                <span className="block text-xs font-medium text-ink-secondary">Kategorie</span>
                <select aria-label="Filtrovat podle kategorie" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={selectClass}>
                  <option value="all">Všechny kategorie</option>
                  {Object.entries(DOCUMENT_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-xs font-medium text-ink-secondary">Pronájem</span>
                <select aria-label="Filtrovat podle pronájmu" value={rentalFilter} onChange={(e) => setRentalFilter(e.target.value)} className={selectClass}>
                  <option value="all">Všechny pronájmy</option>
                  <option value="none">Bez vazby na pronájem</option>
                  {rentals.map((r) => (
                    <option key={r.id} value={r.id}>{describeRental(r)}</option>
                  ))}
                </select>
              </label>
            </div>

            {loadError ? <ErrorState message="Dokumenty se nepodařilo načíst." onRetry={() => void loadDocuments()} /> : isLoading ? (
              <div className="text-center p-4 text-muted text-sm">Načítám dokumenty…</div>
            ) : visibleDocuments.length === 0 ? (
              <div className="border border-dashed border-rule rounded-lg p-6 flex flex-col items-center justify-center text-muted bg-surface-subtle/50">
                <FileText className="w-6 h-6 mb-1.5 text-muted" />
                <p className="text-xs font-semibold text-ink-secondary">
                  {documents.length === 0 ? 'Zákazník zatím nemá žádné dokumenty.' : 'Filtru neodpovídá žádný dokument.'}
                </p>
                {documents.length > 0 && (
                  <button type="button" className="mt-2 text-xs font-semibold text-primary-ink underline" onClick={() => { setTypeFilter('all'); setRentalFilter('all'); }}>Vymazat filtry</button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-rule border border-rule rounded-lg bg-surface overflow-hidden">
                {visibleDocuments.map((doc) => {
                  const rental = doc.rentalId ? rentalById.get(doc.rentalId) : undefined;
                  return (
                    <li key={doc.id} className="flex items-center justify-between py-2.5 px-3.5 hover:bg-surface-subtle/70 transition-colors">
                      {mayWrite && deletingDocId === doc.id ? (
                        <div className="w-full flex flex-wrap items-center justify-between gap-2 bg-danger-soft/80 p-2 rounded border border-danger-border">
                          <div className="min-w-0 flex flex-1 basis-48 items-start gap-2 text-danger text-xs font-semibold pl-1">
                            <AlertTriangle className="w-4 h-4 shrink-0 text-danger" aria-hidden="true" />
                            <span className="min-w-0 [overflow-wrap:anywhere]">Opravdu smazat „{doc.fileName}“?</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button type="button" onClick={() => setDeletingDocId(null)} disabled={isDeleting} className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors">
                              Zrušit
                            </button>
                            <button type="button" onClick={() => confirmDelete(doc.id)} disabled={isDeleting} className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-destructive rounded hover:bg-destructive-hover transition-colors">
                              {isDeleting ? 'Mažu...' : 'Ano, smazat'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="p-2 rounded-md bg-surface-subtle border border-rule text-ink-secondary shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-ink text-sm break-words" title={doc.fileName}>{doc.fileName}</p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted mt-1">
                                <span className="font-medium text-ink-secondary">{formatDocumentType(doc.documentType)}</span>
                                {rental ? (
                                  <span className="text-ink-secondary break-words" title={describeRental(rental)}>
                                    {rental.equipmentName || 'Pronájem'}
                                  </span>
                                ) : doc.rentalId ? (
                                  <span className="font-medium text-ink-secondary bg-surface-raised border border-rule px-1.5 py-0.5 rounded">Archivovaný pronájem</span>
                                ) : (
                                  <span className="text-muted">Bez vazby</span>
                                )}
                                {doc.fileSizeBytes ? <span className="tabular-nums">{formatFileSize(doc.fileSizeBytes)}</span> : null}
                                <span className="tabular-nums">{new Date(doc.createdAt).toLocaleDateString('cs-CZ')}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0 ml-4">
                            <a
                              href={doc.fileUrl}
                              download={doc.fileName}
                              className="p-1.5 text-ink-secondary hover:text-ink hover:bg-surface-subtle rounded-md transition-colors"
                              title="Stáhnout dokument"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            {mayWrite && <button
                              type="button"
                              onClick={() => setDeletingDocId(doc.id)}
                              className="p-1.5 text-muted hover:text-danger hover:bg-danger-soft rounded-md transition-colors cursor-pointer"
                              title="Smazat dokument"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>}
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {mayWrite && <section className="space-y-3 pt-4 border-t border-rule" aria-label="Nahrát dokument">
            <h3 className="font-semibold text-ink text-sm">Nahrát dokument</h3>
            <label htmlFor="document-upload-rental" className="font-medium text-ink-secondary flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-muted" aria-hidden="true" /> Vazba na pronájem
            </label>
            <select
              id="document-upload-rental"
              value={uploadRentalId}
              onChange={(e) => setUploadRentalId(e.target.value)}
              className={selectClass}
            >
              <option value="">Bez vazby na pronájem</option>
              {rentals.map((r) => (
                <option key={r.id} value={r.id}>{r.equipmentName || 'Pronájem'}</option>
              ))}
            </select>
            <FileDropzone
              variant="compact"
              files={attachedDocs}
              onAddFile={handleAddFile}
              onRemoveFile={removeAttachedFile}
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
          </section>}
        </div>

        <div className="dialog-actions flex items-center justify-between gap-3">
          <button type="button" onClick={confirmClose} className="px-3.5 py-1.5 bg-surface border border-rule-strong text-ink-secondary font-semibold text-xs rounded-control">
            Zavřít
          </button>
          {mayWrite && <button
            type="button"
            onClick={handleUpload}
            disabled={attachedDocs.length === 0 || isUploading}
            className="px-4 py-2 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover disabled:opacity-50 rounded-control inline-flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            {isUploading ? 'Nahrávám...' : attachedDocs.length > 1 ? `Nahrát dokumenty (${attachedDocs.length})` : 'Nahrát dokument'}
          </button>}
        </div>
      </div>
    </div>,
    document.body,
  );
};
