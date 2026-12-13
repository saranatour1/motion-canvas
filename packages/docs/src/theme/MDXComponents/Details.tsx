import { Details } from '@docusaurus/theme-common/Details';
import type { Props } from '@theme/MDXComponents/Details';
import React, { ComponentProps, ReactElement } from 'react';
import styles from './Details.module.css';

export default function MDXDetails(props: Props) {
  const items = React.Children.toArray(props.children);
  const summary = items.find(
    (item): item is ReactElement<ComponentProps<'summary'>> =>
      React.isValidElement(item) && item.type === 'summary',
  );
  const children = <>{items.filter(item => item !== summary)}</>;
  return (
    <>
      <Details {...props} summary={summary} className={styles.root}>
        {children}
      </Details>
    </>
  );
}
