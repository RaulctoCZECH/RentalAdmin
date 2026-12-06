import React, { ButtonHTMLAttributes } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  isLoading?: boolean;
  loadingText?: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
}

export const Button: React.FC<ButtonProps> = ({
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
}) => {
  const baseClasses = 'inline-flex items-center justify-center font-medium transition-colors shadow-2xs rounded-md whitespace-nowrap focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed';
  
  const variantClasses = {
    primary: 'bg-primary hover:bg-primary-hover text-on-solid',
    secondary: 'bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary',
    danger: 'bg-destructive hover:bg-destructive-hover text-on-solid',
    ghost: 'bg-transparent hover:bg-surface-raised text-ink-secondary shadow-none',
  };

  const sizeClasses = {
    sm: 'min-h-9 px-3 py-1.5 text-xs',
    md: 'min-h-10 px-3.5 py-2 text-sm',
    lg: 'min-h-11 px-4 py-2 text-base',
  };

  const classes = `${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`;

  return (
    <button
      type={type}
      aria-busy={isLoading || ariaBusy || undefined}
      className={classes}
      disabled={isLoading || disabled}
      {...props}
      style={{
        ...props.style,
        cursor: isLoading ? 'wait' : disabled ? 'not-allowed' : 'pointer'
      }}
    >
      {isLoading ? (
        <>
          <svg aria-hidden="true" className={`animate-spin -ml-1 mr-2 h-4 w-4 ${variant === 'primary' || variant === 'danger' ? 'text-on-solid' : 'text-primary-ink'}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          {loadingText || children}
        </>
      ) : (
        children
      )}
    </button>
  );
};
