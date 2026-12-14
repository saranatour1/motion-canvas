import { createRouter } from '@tanstack/react-router';
import { Message } from './components/Message';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultErrorComponent: () => (
      <Message>Something went wrong. Reload the page to try again.</Message>
    ),
    defaultNotFoundComponent: () => <Message>There is no page here.</Message>,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
