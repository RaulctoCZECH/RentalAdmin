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

export function Badge({ variant = 'neutral', className = '', ...props }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-bold ${variantClasses[variant]} ${className}`}
      {...props}
    />
  );
}
