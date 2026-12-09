The components in this folder are adapted from [coss ui](https://coss.com/ui)
(MIT License, Copyright (c) 2025 coss.com and Origin UI).

Changes from the originals:

- `cn` and `cva` come from `../../lib/utils`, so `clsx`, `tailwind-merge` and
  `class-variance-authority` aren't needed.
- The button has no `loading` state, so the spinner and `lucide-react` aren't
  needed.
- The `"use client"` directives are removed.

`sidebar.tsx` is adapted from the [shadcn/ui](https://ui.shadcn.com) sidebar
(MIT License, Copyright (c) 2023 shadcn). It keeps the same component names and
`data-` attributes, but supports a sidebar on each side and leaves sizing to
`react-resizable-panels`, so its mobile sheet, cookie and tooltip parts are left
out.
