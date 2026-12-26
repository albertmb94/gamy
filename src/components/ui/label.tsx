import { forwardRef } from 'react';
import { cn } from '../../utils/cn';

export const Label = forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label
      ref={ref}
      className={cn('block text-sm font-semibold leading-tight text-foreground', className)}
      {...props}
    />
  ),
);
Label.displayName = 'Label';
