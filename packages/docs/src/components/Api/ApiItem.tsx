import {TOCItem} from '@docusaurus/mdx-loader';
import type {PropDocContent} from '@docusaurus/plugin-content-docs';
import {DocProvider} from '@docusaurus/plugin-content-docs/client';
import useIsBrowser from '@docusaurus/useIsBrowser';
import Item from '@site/src/components/Api/Item';
import Tooltip from '@site/src/components/Tooltip';
import {useApiLookup} from '@site/src/contexts/api';
import {ThemeDictProvider} from '@site/src/contexts/codeTheme';
import {
  DEFAULT_FILTERS,
  matchFilters,
  useFilters,
} from '@site/src/contexts/filters';
import DocItemLayout from '@theme/DocItem/Layout';
import DocItemMetadata from '@theme/DocItem/Metadata';
import React, {useMemo} from 'react';
import type {JSONOutput} from 'typedoc';
import {ReflectionKind} from './ReflectionKind';

const ExperimentalIcon = `
<svg 
  xmlns="http://www.w3.org/2000/svg" 
  viewBox="0 0 24 24" 
  fill="currentColor" 
  class="experimental" 
  data-experimental="data-experimental">
  <path d="M19.8,18.4L14,10.67V6.5l1.35-1.69C15.61,4.48,15.38,4,14.96,4H9.04C8.62,4,8.39,4.48,8.65,4.81L10,6.5v4.17L4.2,18.4 C3.71,19.06,4.18,20,5,20h14C19.82,20,20.29,19.06,19.8,18.4z"/>
</svg>`;

interface ApiItemProps {
  route: {
    reflectionId: number;
    projectId: number;
  };
}

export default function ApiItem({route}: ApiItemProps): React.JSX.Element {
  const lookup = useApiLookup(route.projectId);
  const reflection: JSONOutput.DeclarationReflection =
    lookup[route.reflectionId];
  const [filters] = useFilters();

  const isBrowser = useIsBrowser();
  const toc = useMemo(() => {
    const toc: TOCItem[] = [];
    if (!reflection.groups || reflection.kind === ReflectionKind.Project) {
      return toc;
    }

    // The TOC links only to the members the page shows, so it uses the same
    // filters as `Group`. Until the page is hydrated, it uses the filters the
    // server rendered the page with, so the TOC matches the server's HTML.
    const tocFilters = isBrowser ? filters : DEFAULT_FILTERS;
    for (const group of reflection.groups) {
      const children = (group.children ?? [])
        .map(id => lookup[id])
        .filter(child => child && matchFilters(tocFilters, child));
      // `Group` leaves out the heading when no member passes the filters.
      if (children.length === 0) {
        continue;
      }

      toc.push({
        value: group.title,
        id: group.title,
        level: 2,
      });
      for (const child of children) {
        if (child.hasOwnPage) {
          continue;
        }
        toc.push({
          value: `${child.experimental ? ExperimentalIcon : ''}<code>${
            child.name
          }</code>`,
          // Reflections without their own page always have an anchor.
          id: child.anchor!,
          level: 3,
        });
      }
    }
    return toc;
  }, [filters, reflection, isBrowser]);

  // Docs give `DocProvider` their MDX component, with this data attached to it.
  // API pages render their own content, so they only have the data.
  const content: Omit<PropDocContent, never> = {
    frontMatter: {},
    metadata: {
      id: reflection.docId,
      version: 'current',
      title: reflection.name,
      description: reflection.comment?.summaryText ?? '',
      slug: reflection.url,
      permalink: reflection.url,
      editUrl: reflection.sources?.[0]?.url ?? undefined,
      draft: false,
      unlisted: false,
      // API pages don't come from a file in the docs folder.
      source: '',
      sourceDirName: '',
      lastUpdatedAt: undefined,
      lastUpdatedBy: undefined,
      tags: [],
      frontMatter: {},
      next: reflection.next,
      previous: reflection.previous,
    },
    toc,
    contentTitle: undefined,
    assets: {},
  };

  return (
    <DocProvider content={content as PropDocContent}>
      <ThemeDictProvider>
        <DocItemMetadata />
        <Tooltip>
          <DocItemLayout>
            <Item reflection={reflection} />
          </DocItemLayout>
        </Tooltip>
      </ThemeDictProvider>
    </DocProvider>
  );
}
