import { forwardRef } from 'react';
import { cn } from '../../utils/cn';

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn('input-field disabled:opacity-50', className)}
      {...props}
    />
  ),
);
Input.displayName = 'Input';