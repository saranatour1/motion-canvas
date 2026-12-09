import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
} from '@tanstack/react-router';
import type {ReactNode} from 'react';
import styles from '@motion-canvas/editor-react/styles.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {charSet: 'utf-8'},
      {name: 'viewport', content: 'width=device-width, initial-scale=1'},
      {title: 'Motion Canvas'},
    ],
    links: [
      {rel: 'stylesheet', href: styles},
      // The editor imports the project and its node library once the app has
      // started. Preloading them lets them download alongside the app instead
      // of after it.
      {rel: 'modulepreload', href: '/project/project.js'},
      {rel: 'modulepreload', href: '/project/library.js'},
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  return (
    <RootDocument>
      <Outlet />
    </RootDocument>
  );
}

function RootDocument({children}: {children: ReactNode}) {
  return (
    <html className="dark" lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
