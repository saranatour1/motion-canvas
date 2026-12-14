import { ComponentChildren, HTMLAttributes, Ref } from 'preact';
import { Header } from '../layout';
import styles from './Tabs.module.scss';

export interface PaneProps extends HTMLAttributes<HTMLDivElement> {
  forwardRef?: Ref<HTMLDivElement>;
  title: string;
  id?: string;
  children: ComponentChildren;
}

export function Pane({ title, id, children, forwardRef, ...props }: PaneProps) {
  return (
    <div ref={forwardRef} className={styles.pane} id={id} {...props}>
      <Header>{title}</Header>
      {children}
    </div>
  );
}
