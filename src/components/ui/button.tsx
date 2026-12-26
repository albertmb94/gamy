import { forwardRef } from 'react';
import { cn } from '../../utils/cn';

type Variant = 'default' | 'marker' | 'destructive' | 'outline';
type Size = 'default' | 'lg' | 'icon';

const variants: Record<Variant, string> = {
  default: 'btn-primary',
  marker: 'btn-marker',
  destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
  outline: 'btn-secondary',
};

const sizes: Record<Size, string> = {
  default: '',
  lg: 'btn-lg px-7',
  icon: 'w-11 px-0',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'default', ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        'btn [&_svg]:size-5 [&_svg]:shrink-0',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = 'Button';