import React from 'react';

/** Shared structure for the four lists in a customer's financial workspace. */
export function CustomerLedgerHeader({ title, summary, children, filtersClassName = '' }: {
  title: string;
  summary?: React.ReactNode;
  children?: React.ReactNode;
  filtersClassName?: string;
}) {
  return (
    <header className="customer-ledger-header">
      <div className="customer-ledger-heading">
        <h3>{title}</h3>
        {summary ? <div className="customer-ledger-summary">{summary}</div> : null}
      </div>
      {children && <div className={`customer-ledger-filters ${filtersClassName}`.trim()}>{children}</div>}
    </header>
  );
}
