import React, { useEffect, useId, useRef } from 'react';
import { PAGE_SIZES } from '../../utils/pageSize';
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
  variant?: 'full' | 'compact';
  isLoading?: boolean;
}

export const TablePagination: React.FC<TablePaginationProps> = ({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZES,
  className = '',
  itemLabel = 'záznamů',
  variant = 'compact',
  isLoading = false,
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
  const pageSizeLabelId = useId();
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isLoading && currentPage > totalPages) onPageChange(totalPages);
  }, [currentPage, isLoading, onPageChange, totalPages]);

  const compact = variant === 'compact';
  if (isLoading) return null;
  const scrollToTable = () => {
    const table = navRef.current?.parentElement?.querySelector<HTMLElement>('.section-toolbar, .detail-ledger-toolbar, table, .payments-mobile-list');
    table?.scrollIntoView({ block: 'start', inline: 'nearest' });
  };
  const changePage = (page: number) => {
    if (page === safeCurrentPage) return;
    onPageChange(page);
    scrollToTable();
  };
  const showPageSize = Boolean(onPageSizeChange);

  const pageSizeSelector = showPageSize && onPageSizeChange ? (
    <div className="flex items-center gap-1.5 select-none">
      {compact ? null : <span className="text-xs text-muted font-medium" id={pageSizeLabelId}>Zobrazit:</span>}
      <div
        className="inline-flex items-center bg-surface border border-rule rounded-control p-0.5 shadow-2xs gap-0.5"
        role="group"
        aria-label={compact ? 'Počet řádků na stránku' : undefined}
        aria-labelledby={compact ? undefined : pageSizeLabelId}
      >
        {pageSizeOptions.map((opt) => (
          <button
            key={opt}
            type="button"
            aria-pressed={pageSize === opt}
            aria-label={`${opt} ${itemLabel} na stránku`}
            onClick={() => {
              if (opt === pageSize) return;
              onPageSizeChange(opt);
              if (currentPage !== 1) onPageChange(1);
              scrollToTable();
            }}
            className={`transition-colors cursor-pointer tabular-nums min-w-[2.125rem] rounded-control px-2.5 py-1 text-xs ${
              pageSize === opt
                ? 'bg-primary text-on-solid font-semibold shadow-xs'
                : 'text-ink-secondary hover:text-ink hover:bg-surface-raised'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  const pageSelector = (
      <div className="flex flex-wrap items-center justify-center gap-1 select-none tabular-nums sm:justify-end" role="group" aria-label="Stránky">
        {/* Previous Page Button */}
        <button
          type="button"
          onClick={() => changePage(safeCurrentPage - 1)}
          disabled={safeCurrentPage <= 1}
          className="inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-7 sm:min-w-7 p-1.5 rounded-control border border-rule-strong bg-surface text-ink-secondary hover:text-ink hover:bg-surface-raised disabled:opacity-55 disabled:pointer-events-none transition-colors shadow-2xs cursor-pointer"
          title="Předchozí stránka"
          aria-label="Předchozí stránka"
        >
          <ChevronLeft aria-hidden="true" className="w-3.5 h-3.5" />
        </button>

        {/* Numbered Page Buttons */}
        <div className="contents">
          {pageNumbers.map((p, idx) => {
            if (p === '...') {
              return (
                <span
                  key={`ellipsis-${idx}`}
                  aria-hidden="true"
                  className="px-2 py-1 text-muted tabular-nums text-xs"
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
                onClick={() => changePage(pageNum)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={`Stránka ${pageNum}`}
                className={`min-h-11 min-w-11 sm:min-h-[1.75rem] sm:min-w-[1.75rem] flex items-center justify-center transition-colors cursor-pointer rounded-control px-2.5 py-1 text-xs ${
                  isActive
                    ? 'bg-primary text-on-solid font-semibold shadow-xs'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface-raised'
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
          onClick={() => changePage(safeCurrentPage + 1)}
          disabled={safeCurrentPage >= totalPages}
          className="inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-7 sm:min-w-7 p-1.5 rounded-control border border-rule-strong bg-surface text-ink-secondary hover:text-ink hover:bg-surface-raised disabled:opacity-55 disabled:pointer-events-none transition-colors shadow-2xs cursor-pointer"
          title="Následující stránka"
          aria-label="Následující stránka"
        >
          <ChevronRight aria-hidden="true" className="w-3.5 h-3.5" />
        </button>
      </div>
  );

  return (
    <nav ref={navRef} aria-label="Stránkování"
      className={`justify-items-center border-t border-rule px-3.5 py-2.5 bg-surface-subtle/60 grid grid-cols-1 items-center gap-3 text-xs text-ink-secondary sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] ${className}`}
    >
      <div className={`flex flex-wrap justify-center sm:justify-self-start items-center gap-1.5 select-none ${compact ? '' : 'font-medium'}`}>
        {compact ? (
          <span className="tabular-nums text-ink">{totalItems === 0 ? '0 z 0' : `${startIndex}–${endIndex} z ${totalItems}`}</span>
        ) : (
          <>
            <span>Zobrazeno</span>
            <strong className="tabular-nums text-ink">
              {totalItems === 0 ? '0' : `${startIndex}–${endIndex}`}
            </strong>
            <span>z celkem</span>
            <strong className="tabular-nums text-ink">{totalItems}</strong>
            <span>{itemLabel}</span>
          </>
        )}
      </div>

      <div className="justify-self-center">{pageSizeSelector}</div>
      <div className="sm:justify-self-end">{pageSelector}</div>
    </nav>
  );
};
