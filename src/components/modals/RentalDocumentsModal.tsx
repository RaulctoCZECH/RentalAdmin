import { formatFileSize } from '../../utils/formatters';
import { Spinner } from '../ui/Spinner';
import { ErrorState, LoadingState } from '../ui/AsyncState';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, FileText, Upload, Trash2, Download, AlertTriangle } from 'lucide-react';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import './modal-workspace.css';
import { type ApiDocument, apiClient, getDocumentLinkProps } from '../../api/client';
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
  return_protocol: 'Protokol o vrácení',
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
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen, () => isUploading);
  const requestClose = () => { if (!isUploading) void confirmClose(); };
  useOnClickOutside(modalRef, requestClose, isOpen);
  useOnEscape(requestClose, isOpen);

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
    if (isUploading) return;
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

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div
        ref={modalRef}
        role="dialog"
        aria-label="Smluvní dokumenty a protokoly"
        aria-modal="true"
        className="workspace-drawer documents-drawer"
      >
        <div className="dialog-heading flex items-center justify-between border-b border-rule bg-surface shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-md bg-surface border border-rule text-ink-secondary">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h2 tabIndex={-1} data-dialog-heading className="text-base font-semibold text-ink">
                Dokumenty pronájmu
              </h2>
              <p className="text-xs text-muted">Nájemce: <strong className="text-ink-secondary font-medium">{customerName}</strong></p>
            </div>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={requestClose}
            aria-label="Zavřít dialog"
            className="p-2 rounded-lg text-muted hover:text-ink hover:bg-surface-hover/70 transition-colors cursor-pointer min-w-[2.25rem] min-h-[2.25rem] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="dialog-body flex-1 overflow-y-auto space-y-5 min-h-0 text-xs">
          {/* 1. Existing Documents */}
          <div className="space-y-2.5">
            <h3 className="font-semibold text-ink text-xs flex items-center gap-2">
              <span>Přiložené dokumenty</span>
              <span className="px-1.5 py-0.5 rounded-md bg-surface-raised border border-rule text-ink-secondary tabular-nums font-semibold">
                {documents.length}
              </span>
            </h3>
            {loadError ? <ErrorState message="Dokumenty se nepodařilo načíst." onRetry={() => void loadDocuments()} /> : isLoading ? (
              <LoadingState compact />
            ) : documents.length === 0 ? (
              <div className="border border-dashed border-rule rounded-lg p-6 flex flex-col items-center justify-center text-muted bg-surface-subtle/50">
                <FileText className="w-6 h-6 mb-1.5 text-muted" />
                <p className="text-xs font-semibold text-ink-secondary">K tomuto pronájmu nejsou připojeny žádné dokumenty.</p>
              </div>
            ) : (
            <ul className="divide-y divide-rule border border-rule rounded-lg bg-surface overflow-hidden">
              {documents.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between py-2.5 px-3.5 hover:bg-surface-subtle/70 transition-colors relative">
                  {deletingDocId === doc.id ? (
                    <div className="w-full flex flex-wrap items-center justify-between gap-2 bg-danger-soft/80 p-2 rounded border border-danger-border panel-enter">
                      <div className="flex items-center gap-2 text-danger text-sm font-semibold pl-1">
                        <AlertTriangle className="w-4 h-4 text-danger" />
                        Opravdu smazat?
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDeletingDocId(null)}
                          disabled={isDeleting}
                          className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors"
                        >
                          Zrušit
                        </button>
                        <button
                          type="button"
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
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div className="p-2 rounded-md bg-surface-subtle border border-rule text-ink-secondary shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-ink text-xs truncate" title={doc.fileName}>{doc.fileName}</p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted mt-1">
                            <span className="font-medium text-ink-secondary bg-surface-raised border border-rule px-1.5 py-0.5 rounded">{formatDocumentType(doc.documentType)}</span>
                            <span className="tabular-nums">{doc.fileSizeBytes == null ? 'Velikost neuvedena' : formatFileSize(doc.fileSizeBytes)}</span>
                            <span className="tabular-nums">{new Date(doc.createdAt).toLocaleDateString('cs-CZ')}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 ml-4">
                        <a
                          {...getDocumentLinkProps(doc)}
                          className="p-1.5 text-ink-secondary hover:text-ink hover:bg-surface-subtle rounded-md transition-colors"
                          aria-label="Stáhnout dokument"
                          title="Stáhnout dokument"
                        >
                          <Download className="w-4 h-4" aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          onClick={() => setDeletingDocId(doc.id)}
                          className="p-1.5 text-muted hover:text-danger hover:bg-danger-soft rounded-md transition-colors"
                          aria-label="Smazat dokument"
                          title="Smazat dokument"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          </div>

          {/* 2. Secondary Upload Zone */}
          <div className="bg-surface-subtle/60 border border-rule rounded-lg p-4 space-y-2.5">
            <h3 className="font-semibold text-ink text-xs flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-muted" />
              Nahrát nový dokument k pronájmu
            </h3>

            {isUploading && <p role="status" className="flex items-center gap-2 text-xs font-medium text-ink-secondary"><Spinner />Nahrávám dokument…</p>}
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
        </div>

        <div className="dialog-actions border-t border-rule bg-surface flex justify-end shrink-0">
          <button
            type="button"
            disabled={isUploading}
            onClick={requestClose}
            className="px-4 py-1.5 bg-surface border border-rule-strong text-ink-secondary font-semibold text-xs rounded-md hover:bg-surface-subtle transition-colors cursor-pointer disabled:opacity-50"
          >
            Zavřít
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
