export const buttonBase =
  'flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring';

export const button = `${buttonBase} w-full`;

export const input =
  'h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24';

export const smallButton =
  'inline-flex h-6.5 shrink-0 cursor-pointer items-center justify-center rounded-md border border-input px-2 font-medium text-xs outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring';

export const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
