import { Input as InputPrimitive } from '@base-ui/react/input';
import type React from 'react';
import { cn } from '../../lib/utils';

export type InputProps = Omit<InputPrimitive.Props, 'size'> & {
  size?: 'sm' | 'default';
};

export function Input({
  className,
  size = 'default',
  ...props
}: InputProps): React.ReactElement {
  return (
    <span
      className={cn(
        'relative inline-flex w-full rounded-lg border border-input bg-background not-dark:bg-clip-padding text-base shadow-xs/5 ring-ring/24 transition-shadow has-focus-visible:border-ring has-focus-visible:ring-[3px] has-disabled:opacity-64 has-aria-invalid:border-destructive/36 sm:text-sm dark:bg-input/32',
        className,
      )}
      data-size={size}
      data-slot="input-control"
    >
      <InputPrimitive
        className={cn(
          'w-full min-w-0 rounded-[inherit] bg-transparent outline-none placeholder:text-muted-foreground/72 [&::-webkit-inner-spin-button]:opacity-50',
          size === 'sm'
            ? 'h-7.5 px-[calc(--spacing(2.5)-1px)] sm:h-6.5'
            : 'h-8.5 px-[calc(--spacing(3)-1px)] sm:h-7.5',
        )}
        data-slot="input"
        {...props}
      />
    </span>
  );
}

export { InputPrimitive };
