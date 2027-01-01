import { createFileRoute } from '@tanstack/react-router';
import { Passkeys } from '../../../auth/Passkeys';
import { appHead } from '../../../seo/site';

export const Route = createFileRoute('/_app/_signedIn/passkeys')({
  head: () => appHead('Passkeys'),
  component: PasskeysPage,
});

function PasskeysPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 bg-background p-6 text-foreground">
      <h1 className="font-semibold text-lg">Passkeys</h1>
      <Passkeys />
    </main>
  );
}
