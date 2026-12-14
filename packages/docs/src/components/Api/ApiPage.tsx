import { DocsVersionProvider } from '@docusaurus/plugin-content-docs/client';
import {
  HtmlClassNameProvider,
  ThemeClassNames,
} from '@docusaurus/theme-common';
import { ApiProvider } from '@site/src/contexts/api';
import { FiltersProvider } from '@site/src/contexts/filters';
import api from '@site/src/generated/api';
import sidebar from '@site/src/generated/sidebar';
import DocRoot, { Props } from '@theme/DocRoot';
import Layout from '@theme/Layout';
import React from 'react';

// Docusaurus 3 split the docs page into DocsRoot (layout), DocVersionRoot
// (version context) and DocRoot (sidebar). The API routes aren't docs plugin
// routes, so this wires the three together with a version made up on the spot.
export default function ApiPage(props: Props) {
  return (
    <ApiProvider lookup={api.lookups} urlLookup={api.urlLookups}>
      <FiltersProvider>
        <HtmlClassNameProvider className={ThemeClassNames.wrapper.docsPages}>
          <Layout>
            <DocsVersionProvider
              version={{
                version: 'current',
                pluginId: 'default',
                className: '',
                badge: false,
                noIndex: false,
                docs: {},
                banner: null,
                isLast: false,
                label: 'test',
                docsSidebars: {
                  api: sidebar,
                },
              }}
            >
              <DocRoot {...props} />
            </DocsVersionProvider>
          </Layout>
        </HtmlClassNameProvider>
      </FiltersProvider>
    </ApiProvider>
  );
}
