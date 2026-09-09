import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface TablePaginationProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  className?: string;
  itemLabel?: string;
}

export const TablePagination: React.FC<TablePaginationProps> = ({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  className = '',
  itemLabel = 'záznamů',
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const startIndex = totalItems === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endIndex = Math.min(safeCurrentPage * pageSize, totalItems);

  // Generate page numbers with ellipses
  const getPageNumbers = (): (number | string)[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    if (safeCurrentPage <= 4) {
      return [1, 2, 3, 4, 5, '...', totalPages];
    }

    if (safeCurrentPage >= totalPages - 3) {
      return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }

    return [1, '...', safeCurrentPage - 1, safeCurrentPage, safeCurrentPage + 1, '...', totalPages];
  };

  const pageNumbers = getPageNumbers();

  return (
    <div
      className={`border-t border-slate-200 px-3.5 py-2.5 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600 ${className}`}
    >
      {/* Left: Textual Info */}
      <div className="flex items-center gap-1.5 font-medium select-none">
        <span>Zobrazeno</span>
        <strong className="font-mono text-slate-900 tabular-nums">
          {totalItems === 0 ? '0' : `${startIndex}–${endIndex}`}
        </strong>
        <span>z celkem</span>
        <strong className="font-mono text-slate-900 tabular-nums">{totalItems}</strong>
        <span>{itemLabel}</span>
      </div>

      {/* Center: Page Size Selector */}
      {onPageSizeChange && (
        <div className="flex items-center gap-1.5 select-none">
          <span className="text-[11px] text-slate-500 font-medium">Zobrazit:</span>
          <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs gap-0.5">
            {pageSizeOptions.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onPageSizeChange(opt);
                  onPageChange(1); // reset to page 1 when page size changes
                }}
                className={`transition-colors cursor-pointer focus:outline-none ${
                  pageSize === opt
                    ? 'bg-slate-900 text-white font-medium rounded-lg px-2.5 py-1 text-xs shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg px-2.5 py-1 text-xs'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Right: Page Navigation */}
      <div className="flex items-center gap-1 self-end sm:self-auto select-none">
        {/* Previous Page Button */}
        <button
          type="button"
          onClick={() => onPageChange(safeCurrentPage - 1)}
          disabled={safeCurrentPage <= 1}
          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-2xs cursor-pointer focus:outline-none"
          title="Předchozí stránka"
          aria-label="Předchozí stránka"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>

        {/* Numbered Page Buttons */}
        <div className="flex items-center gap-1">
          {pageNumbers.map((p, idx) => {
            if (p === '...') {
              return (
                <span
                  key={`ellipsis-${idx}`}
                  className="px-2 py-1 text-slate-400 font-mono text-xs"
                >
                  …
                </span>
              );
            }

            const pageNum = Number(p);
            const isActive = pageNum === safeCurrentPage;

            return (
              <button
                key={pageNum}
                type="button"
                onClick={() => onPageChange(pageNum)}
                className={`min-w-[28px] h-[28px] flex items-center justify-center transition-colors cursor-pointer focus:outline-none ${
                  isActive
                    ? 'bg-slate-900 text-white font-medium rounded-lg px-2.5 py-1 text-xs shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg px-2.5 py-1 text-xs'
                }`}
              >
                {pageNum}
              </button>
            );
          })}
        </div>

        {/* Next Page Button */}
        <button
          type="button"
          onClick={() => onPageChange(safeCurrentPage + 1)}
          disabled={safeCurrentPage >= totalPages}
          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-2xs cursor-pointer focus:outline-none"
          title="Následující stránka"
          aria-label="Následující stránka"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
