/** A one-line status shown in the middle of the page. */
export function Message({ children }: { children: string }) {
  return (
    <main className="flex h-dvh items-center justify-center text-muted-foreground text-sm">
      {children}
    </main>
  );
}
