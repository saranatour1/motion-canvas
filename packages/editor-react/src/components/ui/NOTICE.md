The components in this folder are adapted from [coss ui](https://coss.com/ui)
(MIT License, Copyright (c) 2025 coss.com and Origin UI).

Changes from the originals:

- `cn` and `cva` come from `../../lib/utils`, so `clsx`, `tailwind-merge` and
  `class-variance-authority` aren't needed.
- The button has no `loading` state, so the spinner and `lucide-react` aren't
  needed.
- The `"use client"` directives are removed.
