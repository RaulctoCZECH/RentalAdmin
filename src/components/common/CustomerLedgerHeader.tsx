import React from 'react';

/** Shared structure for the four lists in a customer's financial workspace. */
export function CustomerLedgerHeader({ title, summary, children }: {
  title: string;
  summary: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="customer-ledger-header">
      <div className="customer-ledger-heading">
        <h3>{title}</h3>
        <div className="customer-ledger-summary">{summary}</div>
      </div>
      {children && <div className="customer-ledger-filters">{children}</div>}
    </header>
  );
}
