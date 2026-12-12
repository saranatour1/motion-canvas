import {createRouter} from '@tanstack/react-router';
import {Message} from './components/Message';
import {routeTree} from './routeTree.gen';

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    // A page that fails, or a link to nothing, shows a message in place of
    // that page only: the layouts around it, and the sign-in, stay.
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
