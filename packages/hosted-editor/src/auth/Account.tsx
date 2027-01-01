import { useAuthActions } from '@convex-dev/auth/react';
import type { Account as EditorAccount } from '@motion-canvas/editor-react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from 'convex/react';
import { useMemo } from 'react';
import { api } from '../lib/api';
import { forgetCollections } from '../lib/collections';

/**
 * Forgets the copies of projects the editor keeps in this browser, so the
 * next person to sign in here doesn't get them. Saved work is in Convex.
 */
function forgetLocalProjects() {
  for (const key of Object.keys(localStorage)) {
    if (
      key.startsWith('motion-canvas-editor:items:') ||
      key.startsWith('motion-canvas-editor:unsaved:')
    ) {
      localStorage.removeItem(key);
    }
  }
}

/**
 * Who is signed in, for the menu on their picture in the editor, and a way to
 * sign out that also forgets the projects kept in this browser.
 */
export function useAccount(): EditorAccount {
  const me = useQuery(api.users.me);
  const { signOut } = useAuthActions();
  const navigate = useNavigate();
  return useMemo(
    () => ({
      name: me?.name ?? undefined,
      detail: me?.githubLogin ? `@${me.githubLogin}` : undefined,
      image: me?.image ?? undefined,
      onOpenOrganizations: () => void navigate({ to: '/org' }),
      onOpenPasskeys: () => void navigate({ to: '/passkeys' }),
      onSignOut: () => {
        void signOut().then(() => {
          forgetLocalProjects();
          forgetCollections();
        });
      },
    }),
    [me, signOut, navigate],
  );
}
