import React from 'react';
import { statusTones } from '../../utils/statusPresentation';

type BadgeVariant = 'success' | 'neutral' | 'warning' | 'danger';

const variantClasses: Record<BadgeVariant, string> = {
  success: statusTones.green,
  neutral: statusTones.gray,
  warning: statusTones.amber,
  danger: statusTones.red,
};

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({ variant = 'neutral', className = '', children, ...props }: BadgeProps) {
  return (
    <span
      className={`ui-status-pill rounded-md border ${variantClasses[variant]} ${className}`}
      {...props}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}
