import { SelectField } from '../ui/SelectField';
import { DOCUMENT_ACCEPT, documentValidationError } from '../../../server/src/shared/documentPolicy';
import { formatFileSize } from '../../utils/formatters';
export { formatFileSize } from '../../utils/formatters';
import React, { useId, useRef, useState } from 'react';
import { FileUp, Paperclip, CheckCircle2, Trash2, Download, AlertCircle, Tag, Plus, X } from 'lucide-react';
import { DocumentType } from '../../types';

export type DocumentCategory = DocumentType;

export const DOCUMENT_CATEGORY_OPTIONS: { value: DocumentCategory; label: string }[] = [
  { value: 'return_protocol', label: 'Protokol o vrácení' },
  { value: 'purchase_agreement', label: 'Kupní smlouva / Odkup' },
  { value: 'handover_protocol', label: 'Předávací protokol' },
  { value: 'contract', label: 'Smlouva' },
  { value: 'other', label: 'Ostatní' },
];

export const getDocumentCategoryLabel = (category?: string): string => {
  const match = DOCUMENT_CATEGORY_OPTIONS.find((opt) => opt.value === category);
  return match ? match.label : 'Dokument';
};

export interface AttachedDocument {
  id?: string;
  name: string;
  fileName?: string;
  size?: string | number;
  fileSize?: string;
  category: DocumentCategory;
  file?: File;
  fileDataUrl?: string;
  uploadedAt?: string;
}

export interface SelectedFileInfo {
  fileName?: string;
  name?: string;
  fileSize?: string;
  size?: string | number;
  fileType?: string;
  type?: string;
  fileDataUrl?: string;
  uploadedAt?: string;
  category?: DocumentCategory | string;
}

export interface FileDropzoneProps {
  /** Multi-file mode: currently attached documents */
  files?: AttachedDocument[];
  /** Multi-file mode: callback when a file is added */
  onAddFile?: (file: File, category: DocumentCategory) => void;
  /** Multi-file mode: callback when a file is removed by index */
  onRemoveFile?: (index: number, doc?: AttachedDocument) => void;
  /** Multi-file mode: callback when a file's category is updated */
  onUpdateCategory?: (index: number, category: DocumentCategory) => void;
  renderFileFields?: (index: number) => React.ReactNode;
  keepPickerVisible?: boolean;
  /** Multi-file mode: optional callback to download or view a file */
  onDownloadFile?: (doc: AttachedDocument) => void;

  /** Single-file mode: callback fired when a valid file is dropped or selected */
  onFileSelect?: (file: File) => void;
  /** Single-file mode: currently selected file or file metadata object */
  selectedFile?: SelectedFileInfo | File | null;
  /** Single-file mode: callback fired when the user removes the selected file */
  onClear?: () => void;
  /** Single-file mode: optional callback for previewing or downloading the file */
  onDownload?: () => void;

  /** Currently selected document category (e.g. 'handover_protocol') */
  category?: DocumentCategory;
  /** Callback when user changes document category */
  onCategoryChange?: (category: DocumentCategory) => void;
  /** Whether to show the required category select (defaults to true) */
  showCategorySelect?: boolean;
  /** Custom label for the category select */
  categoryLabel?: string;

  /** Allowed file extensions / MIME types for the native file input */
  accept?: string;
  /** Maximum file size in Megabytes. Defaults to 10 MB */
  maxSizeMb?: number;
  /** Main call-to-action text. Defaults to 'Nahrát soubor (PDF, obrázky)' */
  label?: string;
  /** Format and size constraints hint. Defaults to 'PDF, obrázky (max. 10 MB)' */
  formatHint?: string;
  /** Optional secondary action next to the dropzone. */
  actionButton?: React.ReactNode;
  /** External error message string to display */
  error?: string | null;
  /** Whether the dropzone is disabled */
  disabled?: boolean;
  /** Visual layout variant: 'default' | 'vertical' | 'compact' */
  variant?: 'default' | 'vertical' | 'compact';
  /** Legacy shortcut for variant="compact" */
  compact?: boolean;
  /** Additional container styling */
  className?: string;
  /** HTML input id */
  id?: string;
}


/**
 * Standard secondary action button with unified border, rounded corners, and hover states.
 * Secondary action beside a dropzone.
 */
export interface DropzoneSecondaryButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  icon?: React.ReactNode;
}

export const DropzoneSecondaryButton: React.FC<DropzoneSecondaryButtonProps> = ({
  children,
  icon,
  className = '',
  ...props
}) => (
  <button
    type="button"
    className={`px-3.5 py-2.5 bg-surface border border-rule-strong hover:bg-surface-subtle hover:border-rule-strong text-ink-secondary text-xs font-semibold rounded-lg transition-colors shrink-0 cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs ${className}`}
    {...props}
  >
    {icon}
    <span>{children}</span>
  </button>
);

export const FileDropzone: React.FC<FileDropzoneProps> = ({
  files,
  onAddFile,
  onRemoveFile,
  onUpdateCategory,
  renderFileFields,
  keepPickerVisible = false,
  onDownloadFile,
  onFileSelect,
  selectedFile,
  onClear,
  onDownload,
  category,
  onCategoryChange,
  showCategorySelect = true,
  categoryLabel = 'Typ dokumentu (kategorie)',
  accept = DOCUMENT_ACCEPT,
  maxSizeMb = 10,
  label = 'Nahrát soubor (PDF, obrázky)',
  formatHint = 'PDF, obrázky (max. 10 MB)',
  actionButton,
  error,
  disabled = false,
  variant = 'default',
  compact = false,
  className = '',
  id,
}) => {
  const isCompact = compact || variant === 'compact';
  const [isDragging, setIsDragging] = useState(false);
  const [internalError, setInternalError] = useState<string | null>(null);
  const [localCategory, setLocalCategory] = useState<DocumentCategory>(category || 'handover_protocol');
  const [isAddingMore, setIsAddingMore] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const categoryId = useId();

  const displayError = error || internalError;
  const activeCategory = category || localCategory;

  const handleCategorySelect = (newCat: DocumentCategory) => {
    setLocalCategory(newCat);
    onCategoryChange?.(newCat);
  };

  const handleUpdateFileCategory = (index: number, newCat: DocumentCategory) => {
    if (onUpdateCategory) {
      onUpdateCategory(index, newCat);
    } else if (files && files[index]) {
      files[index].category = newCat;
    }
  };

  const validateFile = (file: File): boolean => {
    const policyError = documentValidationError({ fileName: file.name, mimeType: file.type, fileSizeBytes: file.size });
    if (policyError) { setInternalError(policyError); return false; }
    // Validate maximum file size
    if (file.size > maxSizeMb * 1024 * 1024) {
      setInternalError(`Soubor "${file.name}" je příliš velký (max. ${maxSizeMb} MB)`);
      return false;
    }

    // Validate accept patterns if specified
    if (accept) {
      const allowedPatterns = accept
        .split(',')
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean);

      const ext = '.' + (file.name.split('.').pop()?.toLowerCase() || '');
      const mime = file.type.toLowerCase();

      const isAllowed = allowedPatterns.some((pattern) => {
        if (pattern.startsWith('.')) {
          return ext === pattern;
        }
        if (pattern.endsWith('/*')) {
          const group = pattern.slice(0, -2);
          return mime.startsWith(group);
        }
        return mime === pattern;
      });

      if (!isAllowed) {
        setInternalError(`Nepodporovaný formát souboru u "${file.name}" (povolené: ${formatHint || accept})`);
        return false;
      }
    }

    return true;
  };

  const processIncomingFiles = (fileList: FileList | File[]) => {
    setInternalError(null);
    const validFiles: File[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      if (validateFile(f)) {
        validFiles.push(f);
      }
    }

    if (validFiles.length === 0) return;

    if (onAddFile) {
      // Multi-file mode
      validFiles.forEach((f) => onAddFile(f, activeCategory));
      setIsAddingMore(false);
    } else if (onFileSelect) {
      // Single-file fallback
      onFileSelect(validFiles[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;

    const dropped = e.dataTransfer.files;
    if (dropped && dropped.length > 0) {
      processIncomingFiles(dropped);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputFiles = e.target.files;
    if (inputFiles && inputFiles.length > 0) {
      processIncomingFiles(inputFiles);
    }
    // Reset input value so selecting same file again triggers onChange
    e.target.value = '';
  };

  // Helper for single file info normalization
  const singleFileInfo = (() => {
    if (!selectedFile) return null;
    if (selectedFile instanceof File) {
      const ext = selectedFile.name.split('.').pop()?.toLowerCase() || 'DOKUMENT';
      return {
        name: selectedFile.name,
        size: formatFileSize(selectedFile.size),
        type: ext.toUpperCase(),
        category: category,
        fileDataUrl: undefined,
      };
    }
    const name = selectedFile.fileName || selectedFile.name || 'Soubor';
    let sizeStr = '';
    if (typeof selectedFile.size === 'number') {
      sizeStr = formatFileSize(selectedFile.size);
    } else if (selectedFile.fileSize) {
      sizeStr = selectedFile.fileSize;
    } else if (typeof selectedFile.size === 'string') {
      sizeStr = selectedFile.size;
    }
    return {
      name,
      size: sizeStr,
      type: selectedFile.fileType || selectedFile.type || 'DOKUMENT',
      category: selectedFile.category || category,
      fileDataUrl: selectedFile.fileDataUrl,
    };
  })();

  const isMultiMode = files !== undefined;
  const hasFiles = isMultiMode ? files.length > 0 : Boolean(singleFileInfo);

  const picker = (
    <div className={`${isCompact ? 'space-y-2' : 'space-y-3'} ${isMultiMode && isAddingMore && !keepPickerVisible ? 'p-3.5 bg-surface-subtle border border-rule rounded-lg' : ''}`}>
      {/* Záhlaví formuláře při přidávání dalšího dokumentu */}
      {isMultiMode && isAddingMore && !keepPickerVisible && (
        <div className="flex items-center justify-between pb-1">
          <span className="font-semibold text-ink text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-primary-ink" /> Přidat další dokument
          </span>
          <button
            type="button"
            onClick={() => setIsAddingMore(false)}
            className="p-1 text-muted hover:text-ink-secondary hover:bg-surface-hover/60 rounded transition-colors cursor-pointer"
            aria-label="Zrušit přidávání"
            title="Zrušit přidávání"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Povinná kategorizace dokumentu */}
      {showCategorySelect && (
        <div className="space-y-1">
          <label htmlFor={categoryId} className="flex items-center gap-1.5 text-ink-secondary text-xs font-semibold">
            <Tag className="w-3.5 h-3.5 text-primary-ink" />
            <span>{categoryLabel}</span>
            <span aria-hidden="true" className="text-danger">*</span>
          </label>
          <SelectField
            id={categoryId}
            aria-required="true"
            value={activeCategory}
            onChange={(e) => handleCategorySelect(e.target.value as DocumentCategory)}
            disabled={disabled}
            className="w-full px-3 py-2 bg-surface border border-rule-strong rounded text-ink text-xs focus:border-primary transition-colors cursor-pointer shadow-2xs"
          >
            {DOCUMENT_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </SelectField>
        </div>
      )}

      {/* Obdélníková Dropzone */}
      <div className="space-y-2">
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => !disabled && fileInputRef.current?.click()}
          role="button"
          tabIndex={disabled ? -1 : 0}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`w-full border-dashed rounded-lg cursor-pointer transition-colors ${isCompact ? 'border grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-0.5 p-3 text-left' : 'border-2 p-5 text-center flex flex-col items-center justify-center gap-1.5'} ${
            disabled
              ? 'border-rule bg-surface-subtle text-muted cursor-not-allowed pointer-events-none'
              : isDragging
              ? 'border-primary bg-primary-soft/80 text-primary-ink ring-2 ring-primary/20 shadow-xs'
              : 'border-rule-strong bg-surface-subtle/60 hover:bg-primary-soft/40 hover:border-primary text-ink-secondary shadow-2xs'
          }`}
        >
          <div className={`${isCompact ? 'p-1.5 row-span-2' : 'p-2.5 mb-0.5'} bg-primary-soft text-primary-ink rounded-full shrink-0 shadow-2xs`}>
            <FileUp className={isCompact ? 'w-4 h-4' : 'w-5 h-5'} />
          </div>
          <div className="text-xs font-semibold text-ink">
            {label}
          </div>
          <div className="text-xs text-muted font-normal">
            {formatHint}
          </div>
        </div>

        {actionButton && !hasFiles && (
          <div className="w-full flex justify-end">
            {actionButton}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className={`w-full ${isCompact ? 'space-y-2' : 'space-y-3'} ${className}`}>
      {/* Hidden native file input */}
      <input
        ref={fileInputRef}
        id={id}
        type="file"
        multiple={isMultiMode}
        accept={accept}
        disabled={disabled}
        onChange={handleInputChange}
        className="hidden"
      />

      {keepPickerVisible && picker}

      {/* 1. SEZNAM NAHRANÝCH SOUBORŮ (MULTI-UPLOAD REŽIM) */}
      {isMultiMode && hasFiles && (
        <div className="space-y-2">
          <div className="space-y-1.5">
            {files.map((doc, idx) => {
              const docName = doc.name || doc.fileName || 'Dokument';
              const docSize = typeof doc.size === 'number' ? formatFileSize(doc.size) : (doc.size || doc.fileSize || '');

              return (
                <div
                  key={doc.id || `${docName}-${idx}`}
                  className={`${isCompact ? 'p-2 gap-2' : 'p-3 gap-3'} bg-success-soft/80 border border-success-border rounded-lg flex items-center justify-between panel-enter`}
                >
                  <div className="flex flex-1 items-start gap-2.5 min-w-0">
                    <div className="p-1.5 bg-success-soft text-success rounded-md shrink-0">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex min-w-0 items-center gap-2 text-xs">
                        <span className="truncate font-semibold text-ink" title={docName}>{docName}</span>
                        {renderFileFields && docSize && <span className="shrink-0 text-muted tabular-nums">{docSize}</span>}
                      </div>
                      {renderFileFields ? renderFileFields(idx) : (
                      <div className="text-xs text-ink-secondary tabular-nums mt-1 flex items-center gap-2 flex-wrap">
                        <div className="flex min-w-0 max-w-full items-center gap-1">
                          <Tag className="w-3 h-3 text-muted shrink-0" />
                          <SelectField
                            value={doc.category}
                            onChange={(e) => handleUpdateFileCategory(idx, e.target.value as DocumentCategory)}
                            disabled={disabled}
                            aria-label="Kategorie dokumentu"
                            className="max-w-full min-w-0 px-2 py-0.5 bg-surface border border-rule-strong hover:border-primary rounded text-ink text-xs font-medium focus:border-primary focus:outline-hidden transition-colors cursor-pointer shadow-2xs"
                          >
                            {DOCUMENT_CATEGORY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </SelectField>
                        </div>
                        {docSize && (
                          <span className="text-muted tabular-nums">• {docSize}</span>
                        )}
                      </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(onDownloadFile || doc.fileDataUrl) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (onDownloadFile) {
                            onDownloadFile(doc);
                          } else if (doc.fileDataUrl) {
                            const match = /^data:(application\/pdf|image\/(?:jpeg|png|gif|webp|avif));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(doc.fileDataUrl);
                            if (!match) {
                              setInternalError('Nepodporovaný nebo poškozený obsah dokumentu.');
                              return;
                            }
                            const binary = atob(match[2]);
                            const bytes = new Uint8Array(binary.length);
                            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
                            const objectUrl = URL.createObjectURL(new Blob([bytes], { type: match[1].toLowerCase() }));
                            const a = document.createElement('a');
                            a.href = objectUrl;
                            a.download = docName;
                            a.click();
                            window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
                          }
                        }}
                        className="p-1.5 text-muted hover:text-primary-ink hover:bg-success-soft/60 rounded transition-colors cursor-pointer"
                        aria-label="Stáhnout / Náhled"
                        title="Stáhnout / Náhled"
                      >
                        <Download className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                    {onRemoveFile && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setInternalError(null);
                          onRemoveFile(idx, doc);
                        }}
                        className="p-1.5 text-muted hover:text-danger hover:bg-danger-soft rounded transition-colors cursor-pointer"
                        aria-label="Smazat soubor"
                        title="Smazat soubor"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Aktivní tlačítko „+ Přidat další dokument“ pod seznamem */}
          {!keepPickerVisible && !isAddingMore && (
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsAddingMore(true)}
                className="flex-1 py-2 px-3 bg-surface border border-dashed border-primary hover:bg-primary-soft/70 hover:border-primary text-primary-ink text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Přidat další dokument</span>
              </button>
              {actionButton}
            </div>
          )}
        </div>
      )}

      {/* 2. JEDINÝ SOUBOR (ZACHOVÁNÍ ZPĚTNÉ KOMPATIBILITY) */}
      {!isMultiMode && singleFileInfo && (
        <div className="p-3.5 bg-success-soft/80 border border-success-border rounded-lg flex items-center justify-between gap-3 panel-enter">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-success-soft text-success rounded-lg shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div
                className="font-semibold text-ink text-xs truncate flex items-center gap-1.5"
                title={singleFileInfo.name}
              >
                <Paperclip className="w-3.5 h-3.5 text-success shrink-0" />
                <span className="truncate">{singleFileInfo.name}</span>
              </div>
              <div className="text-xs text-ink-secondary tabular-nums mt-1 flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1">
                  <Tag className="w-3 h-3 text-muted shrink-0" />
                  <SelectField
                    value={activeCategory}
                    onChange={(e) => handleCategorySelect(e.target.value as DocumentCategory)}
                    disabled={disabled}
                    aria-label="Kategorie dokumentu"
                    className="px-2 py-0.5 bg-surface border border-rule-strong hover:border-primary rounded text-ink text-xs font-medium focus:border-primary focus:outline-hidden transition-colors cursor-pointer shadow-2xs"
                  >
                    {DOCUMENT_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </SelectField>
                </div>
                {singleFileInfo.size && (
                  <span className="text-muted tabular-nums">• {singleFileInfo.size}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onDownload && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDownload();
                }}
                className="p-1.5 text-ink-secondary hover:text-primary-ink hover:bg-success-soft/60 rounded transition-colors cursor-pointer"
                aria-label="Stáhnout / Náhled"
                title="Stáhnout / Náhled"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            {onClear && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setInternalError(null);
                  onClear();
                }}
                className="p-1.5 text-ink-secondary hover:text-danger hover:bg-danger-soft rounded transition-colors cursor-pointer"
                aria-label="Smazat soubor"
                title="Smazat soubor"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {!keepPickerVisible && (!hasFiles || (isMultiMode && isAddingMore)) && picker}

      {/* Zobrazení chybového stavu */}
      {displayError && (
        <div role="alert" className="p-2.5 bg-danger-soft border border-danger-border rounded-md flex items-center gap-1.5 text-xs text-danger font-medium panel-enter">
          <AlertCircle className="w-4 h-4 text-danger shrink-0" />
          <span>{displayError}</span>
        </div>
      )}
    </div>
  );
};

export default FileDropzone;
