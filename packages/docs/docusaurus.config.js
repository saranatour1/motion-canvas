// @ts-check

/** @type {import('@docusaurus/types').Config} */
const config = {
  title: 'Motion Canvas',
  tagline:
    'A TypeScript library for creating animated videos using the Canvas API.',
  url: 'https://motion-canvas.io',
  baseUrl: '/',
  onBrokenLinks: 'throw',
  favicon: 'img/favicon.svg',
  organizationName: 'motion-canvas',
  projectName: 'motion-canvas.github.io',
  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: 'throw',
    },
  },
  customFields: {
    discordApi:
      'https://discord.com/api/guilds/1071029581009657896/widget.json',
    discordUrl: 'https://chat.motion-canvas.io',
    githubApi: 'https://api.github.com/repos/motion-canvas/motion-canvas',
    githubUrl: 'https://github.com/motion-canvas/motion-canvas',
  },
  themeConfig:
    /** @type {import('@docusaurus/types').ThemeConfig & import('@docusaurus/theme-common').UserThemeConfig & import('@docusaurus/theme-search-algolia').UserThemeConfig} */
    ({
      metadata: [
        { name: 'keywords', content: 'typescript, animation, library' },
      ],
      image: 'img/banner.png',
      colorMode: {
        defaultMode: 'dark',
      },
      mermaid: {
        options: {
          // Mermaid 12, which Docusaurus 3 uses, defaults to a new "neo" look.
          // The classic one is closer to Mermaid 9, which Docusaurus 2 used.
          look: 'classic',
        },
      },
      blog: {
        sidebar: {
          // Docusaurus 3.5 started grouping recent posts by year.
          groupByYear: false,
        },
      },
      navbar: {
        title: 'Motion Canvas',
        logo: {
          alt: 'Motion Canvas Logo',
          src: 'img/logo.svg',
          srcDark: 'img/logo_dark.svg',
        },
        items: [
          {
            type: 'docSidebar',
            sidebarId: 'docs',
            position: 'left',
            label: 'Docs',
          },
          { to: '/api/core', label: 'API', position: 'left' },
          { to: '/blog', label: 'Blog', position: 'left' },
        ],
      },
      footer: {
        links: [
          {
            title: 'Docs',
            items: [
              {
                label: 'Docs',
                to: 'docs',
              },
              {
                label: 'API',
                to: 'api/core',
              },
            ],
          },
          {
            title: 'Community',
            items: [
              {
                label: 'Patreon',
                href: 'https://patreon.com/aarthificial',
              },
              {
                label: 'YouTube',
                href: 'https://youtube.com/aarthificial',
              },
              {
                label: 'Discord',
                href: 'https://chat.motion-canvas.io',
              },
            ],
          },
          {
            title: 'More',
            items: [
              {
                label: 'Blog',
                to: '/blog',
              },
              {
                label: 'GitHub',
                href: 'https://github.com/motion-canvas/motion-canvas',
              },
            ],
          },
        ],
        copyright: `Copyright © ${new Date().getFullYear()} Motion Canvas. Built with Docusaurus.`,
      },
      algolia: {
        appId: 'Q6Z7BJ83RF',
        apiKey: '825d6a74e138e6e1378e9669b22720f0',
        indexName: 'motion-canvasio',
      },
      prism: {
        theme: require('./config/codeTheme'),
        darkTheme: require('./config/codeTheme'),
        // prism-react-renderer 2 no longer bundles bash and diff.
        additionalLanguages: ['bash', 'diff', 'glsl'],
        magicComments: [
          {
            className: 'theme-code-block-highlighted-line',
            line: 'highlight-next-line',
            block: { start: 'highlight-start', end: 'highlight-end' },
          },
          {
            className: 'prettier-ignore',
            line: 'prettier-ignore',
          },
        ],
      },
    }),
  themes: [
    [
      '@docusaurus/theme-classic',
      // Importing this type also loads the `@theme/*` module declarations
      // that the components in `src` use.
      /** @type {import('@docusaurus/theme-classic').Options} */
      ({
        customCss: require.resolve('./src/css/custom.css'),
      }),
    ],
    '@docusaurus/theme-search-algolia',
    '@docusaurus/theme-mermaid',
  ],
  plugins: [
    './typedoc',
    './bundle',
    [
      '@docusaurus/plugin-content-docs',
      /** @type {import('@docusaurus/plugin-content-docs').Options} */
      ({
        routeBasePath: '/docs',
        sidebarPath: 'sidebars.js',
        exclude: ['**/api/core/*.md', '**/api/2d/*.md'],
        showLastUpdateAuthor: true,
        docItemComponent: '@site/src/components/DocPage',
        admonitions: {
          extendDefaults: false,
          keywords: [
            'note',
            'tip',
            'info',
            'caution',
            'danger',
            'experimental',
          ],
        },
        editUrl: ({ versionDocsDirPath, docPath }) =>
          `https://github.com/motion-canvas/motion-canvas/blob/main/packages/docs/${versionDocsDirPath}/${docPath}`,
      }),
    ],
    [
      '@docusaurus/plugin-content-blog',
      /** @type {import('@docusaurus/plugin-content-blog').Options} */
      ({
        showReadingTime: true,
        editUrl: ({ blogDirPath, blogPath }) =>
          `https://github.com/motion-canvas/motion-canvas/blob/main/packages/docs/${blogDirPath}/${blogPath}`,
      }),
    ],
    '@docusaurus/plugin-content-pages',
    '@docusaurus/plugin-debug',
    '@docusaurus/plugin-sitemap',
    // Docusaurus 3.6 moved SVG imports (`import Logo from './logo.svg'`) out of
    // the core and into this plugin. The classic preset adds it by itself.
    '@docusaurus/plugin-svgr',
    [
      './editor',
      {
        examples: [
          {
            name: 'Random',
            fileName: 'random',
            url: 'Random values generator',
          },
          {
            name: 'Quickstart',
            fileName: 'quickstart',
            url: 'Quickstart example',
          },
          {
            name: 'Logging',
            fileName: 'logging',
            url: 'Logging example',
          },
          {
            name: 'Presentation',
            fileName: 'presentation',
            url: 'Presentation example',
          },
        ],
      },
    ],
  ],
};

module.exports = config;
