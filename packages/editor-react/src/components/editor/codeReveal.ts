const revealers = new Set<(at: number) => void>();
let pending: number | null = null;

export function revealInCode(at: number) {
  if (revealers.size === 0) {
    pending = at;
    return;
  }
  for (const reveal of revealers) reveal(at);
}

export function onRevealInCode(reveal: (at: number) => void) {
  revealers.add(reveal);
  if (pending !== null) {
    reveal(pending);
    pending = null;
  }
  return () => {
    revealers.delete(reveal);
  };
}
