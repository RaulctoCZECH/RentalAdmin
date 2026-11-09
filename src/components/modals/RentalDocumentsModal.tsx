import { formatFileSize } from '../../utils/formatters';
import { ErrorState } from '../ui/AsyncState';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useRef } from 'react';
import { X, FileText, Upload, Trash2, Download, AlertTriangle } from 'lucide-react';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { type ApiDocument, apiClient } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { FileDropzone } from '../common/FileDropzone';

import { DocumentType } from '../../types';

export interface RentalDocumentsModalProps {
  rentalId: string;
  customerId: string;
  customerName: string;
  isOpen: boolean;
  onClose: () => void;
}

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  contract: 'Smlouva',
  handover_protocol: 'Předávací protokol',
  return_protocol: 'Vratkový protokol',
  purchase_agreement: 'Kupní smlouva',
  other: 'Ostatní',
};

const formatDocumentType = (type?: string): string => {
  if (!type) return 'Dokument';
  const key = type.toLowerCase();
  return DOCUMENT_TYPE_LABELS[key] || type;
};

export const RentalDocumentsModal: React.FC<RentalDocumentsModalProps> = ({
  rentalId,
  customerId,
  customerName,
  isOpen,
  onClose
}) => {
  const { addToast } = useApp();
  const [documents, setDocuments] = useState<ApiDocument[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [uploadDocType, setUploadDocType] = useState<DocumentType>('contract');
  const [isUploading, setIsUploading] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  const loadDocuments = async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const docs = await apiClient.documents.getByRental(rentalId);
      setDocuments(docs || []);
    } catch (e) {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && rentalId) {
      loadDocuments();
    }
  }, [isOpen, rentalId]);

  const handleAddFile = async (file: File, category: DocumentType) => {
    setIsUploading(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const base64 = event.target?.result as string;
        await apiClient.documents.create({
          customerId,
          rentalId,
          fileName: file.name,
          mimeType: file.type,
          fileSizeBytes: file.size,
          fileUrl: base64,
          documentType: category,
        });
        addToast(`Dokument "${file.name}" byl úspěšně nahrán`, 'success');
        confirmClose.markClean();
        loadDocuments();
      } catch {
        addToast('Chyba při nahrávání dokumentu', 'error');
      } finally {
        setIsUploading(false);
      }
    };
    reader.onerror = () => {
      addToast('Nepodařilo se přečíst soubor', 'error');
      setIsUploading(false);
    };
    reader.readAsDataURL(file);
  };

  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const confirmDelete = async (id: string) => {
    setIsDeleting(true);
    try {
      await apiClient.documents.delete(id);
      addToast('Dokument byl smazán', 'success');
      setDocuments(docs => docs.filter(d => d.id !== id));
      setDeletingDocId(null);
    } catch (err) {
      addToast('Nepodařilo se smazat dokument', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div ref={modalRef} role="dialog" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-5xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] my-auto animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between px-4 py-2 border-b border-rule bg-surface-subtle shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-primary-ink" />
              Dokumenty pronájmu
            </h2>
            <p className="text-xs text-muted mt-0.5">Nájemce: <strong className="text-ink-secondary">{customerName}</strong></p>
          </div>
          <button
            type="button"
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-2 rounded-lg text-muted hover:text-ink-secondary hover:bg-surface-hover/70 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-3 min-h-0 text-xs">
          {/* Vždy viditelná plná nahrávací zóna s povinným výběrem kategorie */}
          <div className="bg-surface-subtle/70 border border-rule rounded-lg p-3 space-y-2">
            <div className="flex justify-between items-center">
              <h3 className="font-semibold text-ink text-xs flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-primary-ink" />
                Nahrát nový dokument k pronájmu
              </h3>
              <span className="text-xs text-muted">PDF, obrázky</span>
            </div>

            <FileDropzone
                variant="compact"
              onAddFile={handleAddFile}
              category={uploadDocType}
              onCategoryChange={(cat) => setUploadDocType(cat)}
              label="Nahrát soubor (PDF, obrázky)"
              formatHint="PDF, obrázky (max. 10 MB)"
              disabled={isUploading}
            />
          </div>

          <div>
            <h3 className="font-semibold text-ink text-xs mb-2">
              Přiložené dokumenty ({documents.length})
            </h3>
            {loadError ? <ErrorState message="Dokumenty se nepodařilo načíst." onRetry={() => void loadDocuments()} /> : isLoading ? (
              <div className="text-center p-4 text-muted text-sm">Načítám dokumenty…</div>
            ) : documents.length === 0 ? (
              <div className="border border-dashed border-rule rounded p-4 flex flex-col items-center justify-center text-muted bg-surface-subtle/50">
                <FileText className="w-8 h-8 mb-2 opacity-30 text-muted" />
                <p className="text-xs font-medium text-ink-secondary">K tomuto pronájmu nejsou připojeny žádné dokumenty.</p>
                <p className="text-xs mt-1 text-muted">Nahrajte nájemní smlouvu nebo předávací protokol pomocí zóny výše.</p>
              </div>
            ) : (
            <ul className="divide-y divide-rule border-t border-rule mt-2">
              {documents.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between py-2 px-2 hover:bg-surface-subtle/70 transition-colors group relative">
                  {deletingDocId === doc.id ? (
                    <div className="w-full flex items-center justify-between bg-danger-soft/80 p-2 rounded border border-danger-border animate-in fade-in zoom-in-95">
                      <div className="flex items-center gap-2 text-danger text-sm font-semibold pl-1">
                        <AlertTriangle className="w-4 h-4 text-danger" />
                        Opravdu smazat?
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setDeletingDocId(null)}
                          disabled={isDeleting}
                          className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors"
                        >
                          Zrušit
                        </button>
                        <button
                          onClick={() => confirmDelete(doc.id)}
                          disabled={isDeleting}
                          className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-destructive border border-transparent rounded hover:bg-destructive-hover transition-colors"
                        >
                          {isDeleting ? 'Mažu...' : 'Ano, smazat'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 overflow-hidden">
                        <div className="text-muted shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-ink text-sm truncate" title={doc.fileName}>{doc.fileName}</p>
                          <div className="flex items-center gap-2 text-xs text-muted mt-0.5">
                            <span className="font-medium text-ink-secondary bg-surface-raised px-1.5 py-0.5 rounded">{formatDocumentType(doc.documentType)}</span>
                            <span>•</span>
                            <span>{doc.fileSizeBytes == null ? 'Velikost neuvedena' : formatFileSize(doc.fileSizeBytes)}</span>
                            <span>•</span>
                            <span>{new Date(doc.createdAt).toLocaleDateString('cs-CZ')}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 ml-4 opacity-0 group-hover:opacity-100 transition-opacity">
                        <a
                          href={doc.fileUrl}
                          download={doc.fileName}
                          className="p-1.5 text-muted hover:text-primary-ink hover:bg-primary-soft rounded transition-colors"
                          title="Stáhnout dokument"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                        <button
                          onClick={() => setDeletingDocId(doc.id)}
                          className="p-1.5 text-muted hover:text-danger hover:bg-danger-soft rounded transition-colors"
                          title="Smazat dokument"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        </div>
        
        <div className="px-3 py-2 border-t border-rule bg-surface-subtle flex justify-end shrink-0">
          <button onClick={confirmClose} className="px-3 py-1.5 bg-surface border border-rule-strong text-ink-secondary font-semibold text-xs rounded hover:bg-surface-subtle transition-colors cursor-pointer">
            Zavřít
          </button>
        </div>
      </div>
    </div>
  );
};
