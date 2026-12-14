import type { Stage } from '@saranatour1/core';
import clsx from 'clsx';
import { HTMLAttributes, RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useSharedSettings } from '../../hooks';
import styles from './Viewport.module.scss';

export interface StageViewProps extends HTMLAttributes<HTMLDivElement> {
  forwardRef?: RefObject<HTMLDivElement>;
  stage: Stage;
}

export function StageView({
  stage,
  className,
  forwardRef,
  ...rest
}: StageViewProps) {
  const localRef = useRef<HTMLDivElement>(null);
  const { background } = useSharedSettings();
  const ref = forwardRef ?? localRef;

  useLayoutEffect(() => {
    ref.current.append(stage.finalBuffer);
    return () => stage.finalBuffer.remove();
  }, [stage, ref]);

  return (
    <div
      className={clsx(
        className,
        (background?.alpha() ?? 0) < 1 && styles.alphaBackground,
      )}
      ref={ref}
      {...rest}
    />
  );
}
