import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { buttonBase } from '../components/styles';
import { SITE_DESCRIPTION, SITE_NAME, pageHead, siteOrigin } from '../seo/site';

const TITLE = `${SITE_NAME}: edit videos in the browser with AI agents`;

const HERO_ALT =
  'The editor with a video on a gradient backdrop, the elements panel, the inspector and a multi-track timeline';

const screenshot = (name: string, width: number) =>
  `/landing/${name}-${width}.webp`;

const srcSet = (name: string, widths: number[]) =>
  widths.map(width => `${screenshot(name, width)} ${width}w`).join(', ');

const SHOWCASE = [
  {
    name: 'vertical',
    width: 960,
    height: 640,
    alt: 'A 9:16 video with two speakers stacked and a word highlighted in the caption',
    title: 'Vertical clips with captions',
    text: 'Turn a wide recording into 9:16, stack the speakers, and add word-by-word captions from a transcript.',
  },
  {
    name: 'clips',
    width: 960,
    height: 600,
    alt: 'The Clips tab listing clips an agent suggested, waiting for review',
    title: 'Clips suggested by agents',
    text: 'Connect Claude, ChatGPT or Cursor over MCP. Agents propose clips and edits, and you approve them or send them back with a note.',
  },
  {
    name: 'effects',
    width: 960,
    height: 487,
    alt: 'A grid of shader effects applied to the same card, from brightness to glow',
    title: 'Effects and color',
    text: 'Dozens of GPU effects, from color grades and blurs to wipes and glows, each one keyframed on the timeline.',
  },
];

const FEATURES = [
  'Keyframes on a multi-track timeline, with comments on any moment',
  'Speed ramps, freeze frames, trims, splits and crop',
  'Code blocks with highlighted lines, LaTeX and diagrams',
  'Product-demo look and auto zoom for screen recordings',
  'Voiceover recording, audio tracks and sound visualizers',
  'MP4 export rendered right in the browser',
  'Version history with a diff and one-click restore',
  'Large uploads, and sign-in with GitHub or a passkey',
];

const FAQ = [
  {
    question: 'Do I need to install anything?',
    answer:
      'No. The editor runs in a modern browser, and exports MP4 files there too.',
  },
  {
    question: 'How do AI agents work on a project?',
    answer:
      'Add the editor as a connector or MCP server in your agent, approve it once, and it can look at frames, add media, cut clips and change items. You can disconnect it at any time.',
  },
  {
    question: 'Where are my projects kept?',
    answer:
      'In your account. Projects, uploads and their history are saved as you work, so they open on any device you sign in on.',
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
        image: `${origin}/og.png`,
        screenshot: [
          `${origin}${screenshot('editor', 1600)}`,
          ...SHOWCASE.map(item => `${origin}${screenshot(item.name, 960)}`),
        ],
        featureList: FEATURES,
        isPartOf: { '@id': `${origin}/#website` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${origin}/#faq`,
        mainEntity: FAQ.map(({ question, answer }) => ({
          '@type': 'Question',
          name: question,
          acceptedAnswer: { '@type': 'Answer', text: answer },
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

function Landing() {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground focus:text-sm"
        href="#main"
      >
        Skip to content
      </a>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-5">
        <Link
          className="flex min-w-0 items-center gap-2.5 font-semibold"
          to="/"
        >
          <img alt="" height={28} src="/favicon.svg" width={28} />
          {SITE_NAME}
        </Link>
        <nav aria-label="Main" className="flex items-center gap-2">
          <Link className={`${secondary} hidden sm:flex`} to="/agents">
            AI agents
          </Link>
          <Link className={primary} to="/editor">
            Open the editor
          </Link>
        </nav>
      </header>

      <main id="main">
        <section
          aria-labelledby="hero-title"
          className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-6 pt-12 pb-16 text-center sm:pt-20"
        >
          <h1
            className="max-w-3xl text-balance font-bold text-4xl tracking-tight sm:text-6xl"
            id="hero-title"
          >
            Edit videos in the browser, with AI agents that help
          </h1>
          <p className="max-w-2xl text-pretty text-lg text-muted-foreground">
            A timeline editor for talks, demos and social clips. Add media,
            captions and effects, let an agent cut the clips, and export MP4
            without installing anything.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link className={primary} to="/editor">
              Open the editor
            </Link>
            <Link className={secondary} to="/agents">
              Connect an AI agent
            </Link>
          </div>
          <img
            alt={HERO_ALT}
            className="mt-8 w-full rounded-xl border border-border shadow-2xl"
            fetchPriority="high"
            height={950}
            sizes="(min-width: 1200px) 1152px, calc(100vw - 48px)"
            src={screenshot('editor', 1600)}
            srcSet={srcSet('editor', [640, 960, 1600])}
            width={1600}
          />
        </section>

        <section
          aria-labelledby="showcase-title"
          className="mx-auto max-w-6xl px-6 py-16"
        >
          <h2
            className="mb-10 text-center font-semibold text-3xl tracking-tight"
            id="showcase-title"
          >
            What it does
          </h2>
          <div className="grid gap-6 md:grid-cols-3">
            {SHOWCASE.map(item => (
              <article
                className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
                key={item.name}
              >
                <img
                  alt={item.alt}
                  className="aspect-[3/2] w-full border-border border-b object-cover object-top"
                  decoding="async"
                  height={item.height}
                  loading="lazy"
                  sizes="(min-width: 1200px) 368px, (min-width: 768px) 30vw, calc(100vw - 48px)"
                  src={screenshot(item.name, 960)}
                  srcSet={srcSet(item.name, [480, 960])}
                  width={item.width}
                />
                <div className="flex flex-col gap-2 p-5">
                  <h3 className="font-semibold">{item.title}</h3>
                  <p className="text-muted-foreground text-sm">{item.text}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section
          aria-labelledby="features-title"
          className="mx-auto max-w-4xl px-6 py-16"
        >
          <h2
            className="mb-8 text-center font-semibold text-3xl tracking-tight"
            id="features-title"
          >
            Also in the box
          </h2>
          <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {FEATURES.map(feature => (
              <li className="flex gap-3 text-sm" key={feature}>
                <span
                  aria-hidden
                  className="mt-1.5 size-2 shrink-0 rotate-45 rounded-[2px] bg-violet-400"
                />
                {feature}
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="faq-title"
          className="mx-auto max-w-3xl px-6 py-16"
        >
          <h2
            className="mb-8 text-center font-semibold text-3xl tracking-tight"
            id="faq-title"
          >
            Questions
          </h2>
          <div className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {FAQ.map(({ question, answer }) => (
              <details className="px-5 py-4" key={question}>
                <summary className="cursor-pointer font-medium">
                  {question}
                </summary>
                <p className="mt-2 text-muted-foreground text-sm">{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section
          aria-labelledby="cta-title"
          className="mx-auto flex max-w-6xl flex-col items-center gap-5 px-6 py-20 text-center"
        >
          <h2 className="font-semibold text-3xl tracking-tight" id="cta-title">
            Pick up where you left off
          </h2>
          <Link className={primary} to="/editor">
            Open the editor
          </Link>
        </section>
      </main>

      <footer className="border-border border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-6 py-6 text-muted-foreground text-sm">
          <p>{SITE_NAME}</p>
          <p>
            Built on{' '}
            <a
              className="underline underline-offset-4 hover:text-foreground"
              href="https://motioncanvas.io"
            >
              Motion Canvas
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
