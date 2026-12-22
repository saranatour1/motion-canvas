import type React from 'react';
import { Suspense, lazy } from 'react';
import { cn } from '../../lib/utils';
import type { CodeEditor as Loaded } from './CodeEditor';

const Loading = lazy(() =>
  import('./CodeEditor').then(module => ({ default: module.CodeEditor })),
);

export function CodeEditor(props: React.ComponentProps<typeof Loaded>) {
  return (
    <Suspense
      fallback={
        <div
          aria-busy
          aria-label={props.label}
          className={cn(
            'h-80 min-h-40 w-full rounded-lg border border-input bg-background dark:bg-input/32',
            props.className,
          )}
        />
      }
    >
      <Loading {...props} />
    </Suspense>
  );
}
