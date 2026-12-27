import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--nexora-radius-control)] text-[13px] font-medium leading-[18px] transition-colors duration-[120ms] ease-out disabled:pointer-events-none disabled:text-[var(--nexora-disabled)] disabled:opacity-70 active:translate-y-[1px]',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--nexora-surface)] text-[var(--nexora-on-surface)] border border-[var(--nexora-outline)] hover:bg-[var(--nexora-surface-high)]',
        primary:
          'bg-[var(--nexora-primary)] text-[var(--nexora-on-primary)] hover:bg-[var(--nexora-primary)]',
        ghost:
          'bg-transparent text-[var(--nexora-on-surface)] hover:bg-[var(--nexora-surface-high)]',
        outline:
          'border border-[var(--nexora-outline)] bg-transparent text-[var(--nexora-on-surface)] hover:bg-[var(--nexora-surface-high)]',
      },
      size: {
        default: 'h-9 px-3',
        sm: 'h-8 px-2.5 text-[12px]',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);

Button.displayName = 'Button';
