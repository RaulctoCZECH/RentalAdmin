import { Spinner } from './Spinner';
import { ButtonHTMLAttributes, forwardRef } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  isLoading?: boolean;
  loadingText?: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'outline-danger' | 'ghost';
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({
  children,
  isLoading,
  loadingText,
  variant = 'primary',
  size = 'md',
  className = '',
  disabled,
  type = 'button',
  'aria-busy': ariaBusy,
  ...props
}, ref) => {
  const baseClasses =
    'inline-flex items-center justify-center font-semibold transition-colors shadow-2xs rounded-control whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed aria-busy:cursor-progress';

  const variantClasses = {
    primary: 'border border-primary bg-primary hover:bg-primary-hover hover:border-primary-hover text-on-solid',
    secondary: 'border border-rule-strong bg-surface hover:bg-surface-subtle text-ink-secondary hover:text-ink',
    danger: 'border border-destructive bg-destructive hover:bg-destructive-hover text-on-solid',
    'outline-danger': 'border border-danger-border bg-surface text-danger hover:bg-danger-soft',
    ghost: 'border border-transparent bg-transparent hover:bg-surface-raised text-ink-secondary hover:text-ink shadow-none',
  };

  const sizeClasses = {
    xs: 'min-h-7 px-2.5 py-1 text-xs',
    sm: 'min-h-[2.125rem] px-3 py-1.5 text-xs',
    md: 'min-h-10 px-3.5 py-2 text-sm',
    lg: 'min-h-11 px-4 py-2 text-base',
  };

  const classes = `${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`.trim();

  return (
    <button
      ref={ref}
      type={type}
      aria-busy={isLoading || ariaBusy || undefined}
      className={classes}
      disabled={isLoading || disabled}
      {...props}
    >
      {isLoading ? (
        <>
          <Spinner className="-ml-1 mr-2 size-4" />
          {loadingText || children}
        </>
      ) : (
        children
      )}
    </button>
  );
});

Button.displayName = 'Button';
