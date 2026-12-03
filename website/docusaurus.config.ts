import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const config: Config = {
  title: 'Altrady Data docs',
  tagline: 'Official JavaScript SDK for the Altrady Data API (@altrady/data, formerly coinrayjs)',
  favicon: 'img/favicon.ico',

  future: {v4: true},

  // Served by coinray-rails at www.altrady.com/market-data/docs (via the Cloudflare
  // Worker) and data.altrady.com/market-data/docs. DOCS_URL / DOCS_BASE_URL override.
  url: process.env.DOCS_URL || 'https://www.altrady.com',
  baseUrl: process.env.DOCS_BASE_URL || '/market-data/docs/',
  trailingSlash: false,
  organizationName: 'coinrayio',
  projectName: 'coinrayjs',

  onBrokenLinks: 'warn',
  // .md files are CommonMark (not MDX), so docs written for GitHub render as-is.
  markdown: {format: 'detect', hooks: {onBrokenMarkdownLinks: 'warn'}},

  i18n: {defaultLocale: 'en', locales: ['en']},

  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',
        },
        blog: false,
        theme: {customCss: './src/css/custom.css'},
      } satisfies Preset.Options,
    ],
  ],

  plugins: [
    [
      // For AI agents: llms.txt (index), llms-full.txt (everything in one file)
      // and a plain .md copy of every page, generated at build time.
      'docusaurus-plugin-llms',
      {
        title: 'Altrady Data and Altrady Charts developer docs',
        description: 'Developer docs for the Altrady Data JavaScript SDK (@altrady/data: real-time crypto market data, candles and trading; formerly coinrayjs) and for Altrady Charts (@altrady/charts, -pro, -enterprise: an embeddable trading-chart library).',
        generateLLMsTxt: true,
        generateLLMsFullTxt: true,
        generateMarkdownFiles: true,
        excludeImports: true,
        removeDuplicateHeadings: true,
        includeOrder: ['docs/index.md', 'docs/getting-started.md', 'docs/realtime-data.md', 'docs/historical-candles.md', 'docs/trading.md', 'docs/api/index.md', 'docs/api/classes/AltradyData.md', 'docs/api/classes/AltradyDataCache.md', 'docs/api/**/*', 'docs/charts/index.md', 'docs/charts/getting-started.md', 'docs/charts/**/*'],
        rootContent: 'Use the npm package `@altrady/data` (class `AltradyData`; `coinrayjs` / `Coinray` are the old names of the same package). Endpoints default to https://data-gateway.altrady.com. Market symbols are EXCHANGE_QUOTE_BASE, e.g. BINA_USDT_BTC. Get an API key at https://data.altrady.com/api_keys. Altrady Charts docs are under /charts: packages @altrady/charts (Community), @altrady/charts-pro and @altrady/charts-enterprise, downloaded as a .tgz from the Charts page at data.altrady.com after accepting the licence; class AltradyCharts, fed by a Datafeed via createDataLoader.',
      },
    ],
    [
      'docusaurus-plugin-typedoc',
      {
        entryPoints: ['../lib/index.ts'],
        tsconfig: '../tsconfig.types.json',
        out: 'docs/api',
        sidebar: {pretty: true},
        readme: 'none',
      },
    ],
  ],

  themes: ['@docusaurus/theme-live-codeblock'],

  themeConfig: {
    colorMode: {defaultMode: 'dark', respectPrefersColorScheme: false},
    metadata: [
      {name: 'description', content: 'Altrady Data JavaScript SDK docs: real-time crypto market data, candles and trading for your app.'},
    ],
    navbar: {
      title: 'Data docs',
      logo: {
        alt: 'Altrady',
        src: 'img/altrady-logo.svg',
        srcDark: 'img/altrady-logo-white.svg',
        href: 'https://www.altrady.com/market-data',
        target: '_self',
      },
      items: [
        {type: 'docSidebar', sidebarId: 'guides', position: 'left', label: 'Data SDK'},
        {type: 'docSidebar', sidebarId: 'api', position: 'left', label: 'SDK API reference'},
        {type: 'docSidebar', sidebarId: 'charts', position: 'left', label: 'Altrady Charts'},
        {href: 'https://www.altrady.com/market-data/docs/llms.txt', label: 'For AI agents', position: 'right', target: '_self'},
        {href: 'https://www.altrady.com/market-data/pricing', label: 'Pricing', position: 'right', target: '_self'},
        {href: 'https://data.altrady.com/sign_up', label: 'Get API key', position: 'right', className: 'button--cta', target: '_self'},
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Docs',
          items: [
            {label: 'Getting started', to: '/getting-started'},
            {label: 'API reference', to: '/api'},
            {label: 'Altrady Charts', to: '/charts'},
          ],
        },
        {
          title: 'Altrady Data',
          items: [
            {label: 'Market data API', href: 'https://www.altrady.com/market-data', target: '_self'},
            {label: 'Pricing', href: 'https://www.altrady.com/market-data/pricing', target: '_self'},
            {label: 'Sign in', href: 'https://data.altrady.com/sign_in', target: '_self'},
          ],
        },
        {
          title: 'Developers',
          items: [
            {label: 'npm: @altrady/data', href: 'https://www.npmjs.com/package/@altrady/data'},
            {label: 'llms.txt', href: 'https://www.altrady.com/market-data/docs/llms.txt', target: '_self'},
          ],
        },
      ],
      copyright: `© ${new Date().getFullYear()} Altrady B.V.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.vsDark,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
