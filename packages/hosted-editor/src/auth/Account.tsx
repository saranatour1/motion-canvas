import {useAuthActions} from '@convex-dev/auth/react';
import {useQuery} from 'convex/react';
import {api} from '../lib/api';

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

/** Who is signed in, and a way to sign out. */
export function Account() {
  const me = useQuery(api.users.me);
  const {signOut} = useAuthActions();
  return (
    <button
      className="flex size-7 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-muted font-medium text-muted-foreground text-xs outline-none hover:ring-2 hover:ring-ring/40 focus-visible:ring-2 focus-visible:ring-ring group-data-[collapsible=icon]/sidebar:hidden"
      onClick={async () => {
        await signOut();
        forgetLocalProjects();
      }}
      aria-label="Sign out"
      title={`${me?.name ? `Signed in as ${me.name}. ` : ''}Click to sign out.`}
      type="button"
    >
      {me?.image ? (
        <img alt="" className="size-full object-cover" src={me.image} />
      ) : (
        (me?.name?.[0]?.toUpperCase() ?? '?')
      )}
    </button>
  );
}
