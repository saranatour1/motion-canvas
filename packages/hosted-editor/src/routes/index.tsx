import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { buttonBase } from '../components/styles';
import { SITE_DESCRIPTION, SITE_NAME, pageHead, siteOrigin } from '../seo/site';

const TITLE = `${SITE_NAME}: the simplest editor out there`;

const REPO = 'https://github.com/saranatour1/motion-canvas';

const HERO_ALT =
  'The editor with a video on a gradient backdrop, the elements panel, the inspector and a multi-track timeline';

const screenshot = (width: number) => `/landing/editor-${width}.webp`;

const CORS = `{
  "rules": [
    {
      "allowed": {
        "origins": ["http://localhost:4173"],
        "methods": ["GET", "PUT"],
        "headers": ["Content-Type"]
      },
      "maxAgeSeconds": 3600
    }
  ]
}`;

const STEPS = [
  {
    title: 'Get the code',
    text: 'You need Node.js, pnpm, a Convex account and a Cloudflare account.',
    code: `git clone ${REPO}.git
cd motion-canvas
pnpm install
pnpm exec vp run --filter "@saranatour1/*" build`,
  },
  {
    title: 'Run it on your machine',
    text: 'Serves the editor at http://localhost:4173. Without a backend, projects stay in the browser.',
    code: 'pnpm exec vp run --filter @motion-canvas/hosted-editor dev',
  },
  {
    title: 'Create the backend',
    text: 'Links a Convex deployment and writes its URL to .env.local. If it stops on missing variables, finish the next three steps and run it again.',
    code: `cd packages/hosted-editor
npx convex dev`,
  },
  {
    title: 'Make a bucket for media',
    text: 'Create an R2 bucket with the CORS rule below saved as cors.json, then an R2 API token with Object Read & Write on it.',
    code: `npx wrangler r2 bucket create my-editor-media
npx wrangler r2 bucket cors set my-editor-media --file cors.json`,
    file: CORS,
  },
  {
    title: 'Add GitHub sign-in',
    text: 'Create a GitHub OAuth app with the callback URL https://<deployment>.convex.site/oauth/github/callback. Passkeys need no setup.',
  },
  {
    title: 'Set the backend’s variables',
    text: 'APP_URLS lists the editor’s origins, comma separated. Then run npx convex dev again.',
    code: `npx convex env set APP_URLS http://localhost:4173
npx convex env set AUTH_GITHUB_CLIENT_ID <client id>
npx convex env set AUTH_GITHUB_CLIENT_SECRET <client secret>
npx convex env set R2_BUCKET my-editor-media
npx convex env set R2_ENDPOINT https://<account id>.r2.cloudflarestorage.com
npx convex env set R2_ACCESS_KEY_ID <access key id>
npx convex env set R2_SECRET_ACCESS_KEY <secret access key>`,
  },
  {
    title: 'Deploy it',
    text: 'Rename the Worker in wrangler.jsonc. The deploy script pushes the backend to Convex production and uploads the Worker. Set the variables again with --prod, add the Worker’s origin to the bucket’s CORS rule and use a production OAuth app.',
    code: `npx wrangler login
pnpm run deploy
npx convex env set --prod APP_URLS https://<your editor's domain>`,
  },
  {
    title: 'Connect an agent',
    text: 'Add https://<deployment>.convex.site/mcp as a connector and approve it on /connect, or use an API key from /agents. Captions need a paid Convex plan.',
    code: `claude mcp add --transport http motion-canvas \\
  https://<deployment>.convex.site/mcp \\
  --header "Authorization: Bearer <api key>"`,
  },
];

const jsonLd = (origin: string) =>
  JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: 'en',
      },
      {
        '@type': 'WebApplication',
        '@id': `${origin}/#app`,
        name: SITE_NAME,
        url: `${origin}/editor`,
        description: SITE_DESCRIPTION,
        applicationCategory: 'MultimediaApplication',
        applicationSubCategory: 'Video editor',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript and WebGL',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        image: `${origin}/og.png`,
        screenshot: `${origin}${screenshot(1600)}`,
        isPartOf: { '@id': `${origin}/#website` },
      },
      {
        '@type': 'HowTo',
        '@id': `${origin}/#self-host`,
        name: `Host ${SITE_NAME} yourself`,
        tool: [
          'Node.js',
          'pnpm',
          'Convex',
          'Cloudflare Workers',
          'Cloudflare R2',
        ],
        step: STEPS.map(({ title, text }, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: title,
          text,
          url: `${origin}/#step-${index + 1}`,
        })),
      },
    ],
  }).replace(/</g, '\\u003c');

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): { project?: string } =>
    typeof search.project === 'string' && search.project
      ? { project: search.project }
      : {},
  beforeLoad: ({ search }) => {
    if (search.project) {
      throw redirect({ to: '/editor', search, statusCode: 301 });
    }
  },
  head: () => ({
    ...pageHead({ title: TITLE, description: SITE_DESCRIPTION, path: '/' }),
    scripts: [{ type: 'application/ld+json', children: jsonLd(siteOrigin()) }],
  }),
  component: Landing,
});

const primary = `${buttonBase} whitespace-nowrap bg-primary px-4 text-primary-foreground hover:bg-primary/90`;
const secondary = `${buttonBase} whitespace-nowrap border border-input px-4 hover:bg-accent`;
const link = 'underline underline-offset-4 hover:text-foreground';

function Code({ children, label }: { children: string; label: string }) {
  return (
    <pre
      aria-label={label}
      className="overflow-x-auto rounded-lg border border-border bg-muted/40 px-4 py-3 text-[13px] leading-relaxed"
    >
      <code>{children}</code>
    </pre>
  );
}

function Landing() {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground focus:text-sm"
        href="#main"
      >
        Skip to content
      </a>
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-5">
        <Link
          className="flex min-w-0 items-center gap-2.5 font-semibold"
          to="/"
        >
          <img alt="" height={28} src="/favicon.svg" width={28} />
          {SITE_NAME}
        </Link>
        <nav aria-label="Main" className="flex items-center gap-2">
          <Link className={primary} to="/editor">
            Open the editor
          </Link>
        </nav>
      </header>

      <main id="main">
        <section
          aria-labelledby="hero-title"
          className="mx-auto flex max-w-5xl flex-col items-center gap-6 px-6 pt-12 pb-16 text-center sm:pt-20"
        >
          <h1
            className="max-w-3xl text-balance font-bold text-4xl tracking-tight sm:text-6xl"
            id="hero-title"
          >
            The simplest editor out there
          </h1>
          <p className="max-w-xl text-pretty text-lg text-muted-foreground">
            Drop in media, line it up on a timeline and export MP4, all in the
            browser.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link className={primary} to="/editor">
              Open the editor
            </Link>
            <a className={secondary} href="#self-host">
              Host it yourself
            </a>
          </div>
          <img
            alt={HERO_ALT}
            className="mt-8 w-full rounded-xl border border-border shadow-2xl"
            fetchPriority="high"
            height={950}
            sizes="(min-width: 1072px) 1024px, calc(100vw - 48px)"
            src={screenshot(1600)}
            srcSet={[640, 960, 1600]
              .map(width => `${screenshot(width)} ${width}w`)
              .join(', ')}
            width={1600}
          />
        </section>

        <section
          aria-labelledby="self-host"
          className="mx-auto max-w-3xl px-6 py-16"
        >
          <h2
            className="scroll-mt-6 font-semibold text-3xl tracking-tight"
            id="self-host"
          >
            Host it yourself
          </h2>
          <p className="mt-3 text-muted-foreground">
            Open source on{' '}
            <a className={link} href={REPO}>
              GitHub
            </a>
            . Runs on Cloudflare and Convex.
          </p>
          <ol className="mt-10 flex flex-col gap-10">
            {STEPS.map(({ title, text, code, file }, index) => (
              <li
                className="flex scroll-mt-6 gap-4"
                id={`step-${index + 1}`}
                key={title}
              >
                <span
                  aria-hidden
                  className="flex size-7 shrink-0 items-center justify-center rounded-full bg-violet-400/15 font-semibold text-sm text-violet-300"
                >
                  {index + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3">
                  <h3 className="font-semibold text-lg">{title}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">
                    {text}
                  </p>
                  {code && <Code label={`${title}: commands`}>{code}</Code>}
                  {file && <Code label="cors.json">{file}</Code>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-border border-t">
        <div className="mx-auto max-w-5xl px-6 py-6 text-muted-foreground text-sm">
          <p>
            Built on{' '}
            <a className={link} href="https://motioncanvas.io">
              Motion Canvas
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
