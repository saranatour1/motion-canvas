import type { LooseInputHTMLAttributes } from 'preact';
import styles from './Controls.module.scss';

// Preact types `type`, `role` and `list` together, and this sets the type.
type InputProps = Omit<
  LooseInputHTMLAttributes<HTMLInputElement>,
  'type' | 'role' | 'list'
>;

export function Checkbox(props: InputProps) {
  return <input type="checkbox" className={styles.checkbox} {...props} />;
}
