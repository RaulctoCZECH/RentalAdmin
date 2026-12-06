import React, { Component, type ErrorInfo, type ReactNode, useState } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { AlertTriangle, Check, ChevronDown, Copy, Home, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorDetails {
  title: string;
  description: string;
  technicalSummary: string;
  isNotFound?: boolean;
  requiresReload?: boolean;
}

function isChunkLoadFailure(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('chunkloaderror') ||
    normalized.includes('failed to fetch dynamically imported module') ||
    normalized.includes('importing a module script failed') ||
    normalized.includes('error loading dynamically imported module')
  );
}

function describeError(error: unknown): ErrorDetails {
  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      return {
        isNotFound: true,
        title: 'Stránka nebyla nalezena',
        description: 'Požadovaná adresa v aplikaci neexistuje nebo byla přesunuta. Zkontrolujte odkaz nebo se vraťte na přehled.',
        technicalSummary: `HTTP ${error.status}${error.statusText ? ` ${error.statusText}` : ''}`,
      };
    }
    const detail = typeof error.data === 'string' && error.data.trim() ? `\n${error.data.trim()}` : '';
    return {
      title: 'Nepodařilo se zobrazit stránku',
      description: 'Došlo k chybě při načítání této části aplikace. Vaše uložená data jsou v bezpečí.',
      technicalSummary: `HTTP ${error.status}${error.statusText ? ` ${error.statusText}` : ''}${detail}`,
    };
  }

  if (error instanceof Error) {
    const message = error.message || error.name || 'Neznámá chyba aplikace';
    if (isChunkLoadFailure(message)) {
      return {
        title: 'Část aplikace se nepodařilo načíst',
        description: 'Zkontrolujte připojení a obnovte stránku.',
        requiresReload: true,
        technicalSummary: `${error.name}: ${message}`,
      };
    }
    const stackLines = error.stack
      ? error.stack.split('\n').slice(0, 8).join('\n')
      : `${error.name}: ${message}`;
    return {
      title: 'Něco se nepovedlo',
      description: 'Rozhraní narazilo na neočekávanou chybu. Vaše uložená data jsou v bezpečí — zkuste operaci zopakovat nebo obnovit stránku.',
      technicalSummary: stackLines,
    };
  }

  const fallbackText = typeof error === 'string' && error.trim() ? error.trim() : 'Neočekávaná chyba bez upřesnění.';
  return {
    title: 'Něco se nepovedlo',
    description: 'Rozhraní narazilo na neočekávanou chybu. Vaše uložená data jsou v bezpečí — zkuste stránku obnovit.',
    technicalSummary: fallbackText,
  };
}

interface ErrorFallbackViewProps {
  error: unknown;
  onReset?: () => void;
  onNavigateDashboard?: () => void;
  fullViewport?: boolean;
}

export const ErrorFallbackView: React.FC<ErrorFallbackViewProps> = ({
  error,
  onReset,
  onNavigateDashboard,
  fullViewport = false,
}) => {
  const [copied, setCopied] = useState(false);
  const details = describeError(error);
  const canResetView = Boolean(onReset && !details.isNotFound && !details.requiresReload);

  const handleReload = () => {
    window.location.reload();
  };

  const handleGoDashboard = () => {
    if (onNavigateDashboard) {
      onNavigateDashboard();
    } else {
      window.location.assign('/');
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(details.technicalSummary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Schránka nemusí být v prohlížeči povolena; v tom případě uživatel může detail označit ručně.
    }
  };

  const card = (
    <section
      role="alert"
      aria-live="assertive"
      className="panel w-full max-w-xl p-6 sm:p-7 space-y-5"
    >
      <div className="flex items-start gap-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-panel border border-danger-border bg-danger-soft text-danger">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          {fullViewport ? (
            <h1 className="text-lg font-semibold text-ink tracking-tight">
              {details.title}
            </h1>
          ) : (
            <h2 className="text-lg font-semibold text-ink tracking-tight">
              {details.title}
            </h2>
          )}
          <p className="text-sm leading-relaxed text-ink-secondary">
            {details.description}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {canResetView ? (
          <button
            type="button"
            onClick={onReset}
            className="page-action cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Zkusit znovu</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleReload}
            className="page-action cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Obnovit stránku</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleGoDashboard}
          className="inline-flex items-center gap-1.5 min-h-[2.125rem] px-3 py-1.5 rounded-control border border-rule-strong bg-surface hover:bg-surface-subtle text-ink-secondary hover:text-ink text-xs font-semibold transition-colors cursor-pointer"
        >
          <Home className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Přejít na přehled</span>
        </button>

        {canResetView && (
          <button
            type="button"
            onClick={handleReload}
            className="inline-flex items-center gap-1.5 min-h-[2.125rem] px-3 py-1.5 rounded-control border border-rule-strong bg-surface hover:bg-surface-subtle text-ink-secondary hover:text-ink text-xs font-semibold transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Obnovit stránku</span>
          </button>
        )}
      </div>

      <details className="group border-t border-rule pt-4">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-muted hover:text-ink">
          <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
          <span>Technický detail chyby</span>
        </summary>
        <div className="mt-3 space-y-2">
          <pre className="max-h-48 overflow-auto rounded-control border border-rule bg-surface-subtle p-3 text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
            {details.technicalSummary}
          </pre>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary-ink hover:underline cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  <span>Zkopírováno</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kopírovat detail chyby</span>
                </>
              )}
            </button>
          </div>
        </div>
      </details>
    </section>
  );

  if (fullViewport) {
    return (
      <div className="app-shell flex min-h-dvh w-full items-center justify-center p-4 sm:p-6 font-sans text-ink antialiased">
        {card}
      </div>
    );
  }

  return (
    <div className="workspace-page items-center justify-center py-12">
      {card}
    </div>
  );
};

export const RouteErrorFallback: React.FC = () => {
  const error = useRouteError();
  return <ErrorFallbackView error={error} fullViewport />;
};

interface ViewErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  onNavigateDashboard?: () => void;
}

interface ViewErrorBoundaryState {
  error: Error | null;
}

export class ViewErrorBoundary extends Component<ViewErrorBoundaryProps, ViewErrorBoundaryState> {
  state: ViewErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ViewErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error('ViewErrorBoundary zachytila chybu zobrazení:', error, info);
    }
  }

  componentDidUpdate(prevProps: ViewErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  handleReset = () => {
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return (
        <ErrorFallbackView
          error={this.state.error}
          onReset={this.handleReset}
          onNavigateDashboard={() => {
            this.setState({ error: null });
            this.props.onNavigateDashboard?.();
          }}
        />
      );
    }
    return this.props.children;
  }
}
