<br/>
<p align="center">
  <a href="https://motion-canvas.github.io">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://motion-canvas.github.io/img/logo_dark.svg">
      <img width="180" alt="Motion Canvas logo" src="https://motion-canvas.github.io/img/logo.svg">
    </picture>
  </a>
</p>
<p align="center">
  <a href="https://vitejs.dev"><img src="https://img.shields.io/badge/powered%20by-vite-646cff?style=flat" alt="powered by vite"></a>
  <a href="https://www.npmjs.com/package/@saranatour1/core"><img src="https://img.shields.io/npm/v/@saranatour1/core?style=flat" alt="npm package version"></a>
  <a href="https://chat.motion-canvas.io"><img src="https://img.shields.io/discord/1071029581009657896?style=flat&logo=discord&logoColor=fff&color=404eed" alt="discord"></a>
</p>
<br/>

# Motion Canvas

Motion Canvas is two things:

- A TypeScript library that uses generators to program animations.
- An editor providing a real-time preview of said animations.

It's a specialized tool designed to create informative vector animations and
synchronize them with voice-overs.

Aside from providing the preview, the editor allows you to edit certain aspects
of the animation which could otherwise be tedious.

## Using Motion Canvas

Check out our [getting started][docs] guide to learn how to use Motion Canvas.

## Developing Motion Canvas locally

The project is maintained as one monorepo containing the following packages:

| Name          | Description                                                    |
| ------------- | -------------------------------------------------------------- |
| `2d`          | The default renderer for 2D motion graphics                    |
| `core`        | All logic related to running and rendering animations.         |
| `create`      | A package for bootstrapping new projects.                      |
| `docs`        | [Our documentation website.][docs]                             |
| `e2e`         | End-to-end tests.                                              |
| `examples`    | Animation examples used in documentation.                      |
| `internal`    | Internal helpers used for building the packages.               |
| `player`      | A custom element for displaying animations in a browser.       |
| `template`    | A template project included for developer's convenience.       |
| `ui`          | The user interface used for editing.                           |
| `vite-plugin` | A plugin for Vite used for developing and bundling animations. |

The repository uses [Vite+](https://viteplus.dev/guide/) and its `vp` command,
with the [pnpm](https://pnpm.io) version pinned in `package.json`. Install `vp`
once by following the [Vite+ guide](https://viteplus.dev/guide/). After cloning
the repo, run `vp install` in the root of the project to install all necessary
dependencies. Then run `vp run --filter "@saranatour1/*" build` to build all the
packages.

### Developing Editor

When developing the editor, run the following command:

```bash
vp run template:dev
```

It will start a vite server that watches the `core`, `2d`, `ui`, and
`vite-plugin` packages. The `template` package itself contains a simple Motion
Canvas project that can be used during development.

### Developing the hosted editor

The hosted editor (`packages/hosted-editor`) is the app behind the editor
website: a landing page at `/` and the editor at `/editor`. After building the
packages, run:

```bash
vp run --filter @motion-canvas/hosted-editor dev
```

It serves the app at `http://localhost:4173`. Without a backend, projects stay
in the browser and nobody signs in. To save projects, sign in, upload media and
connect AI agents, run `npx convex dev` once in `packages/hosted-editor`: it
links a Convex deployment and writes its URL to `.env.local`. Then set the
deployment's environment variables, listed in
`packages/backend/convex/README.md`, with `npx convex env set`.

The Convex functions live in `packages/backend`, and `convex.json` in
`packages/hosted-editor` points the Convex CLI at them. The editor never imports
that package: it reads the functions' types from `src/lib/convexApi.ts`, which
`vp run --filter @motion-canvas/hosted-editor api` writes from the running
deployment with convex-helpers. Run it after changing a public function, while
`npx convex dev` runs. Code both sides use lives in `packages/shared`.

### Developing Player

To develop the player, first build the template: `vp run template:build`. Then,
start `vp run player:dev`.

## Installing a local version of Motion Canvas in a project

It can be useful to install a local version of Motion Canvas in a standalone
project. For example, when you want to use your own fork with some custom-made
features to create your animations.

Let's assume the following project structure:

```
projects/
├── motion-canvas/ <- your local monorepo
└── my-project/ <- a bootstrapped project
    └── package.json
```

You can link the local packages from the monorepo by updating the `package.json`
of your project. Simply replace the version with a `file:` followed by a
relative path to the package you want to link:

```diff
  "dependencies": {
-   "@saranatour1/core": "^3.11.0",
+   "@saranatour1/core": "file:../motion-canvas/packages/core",
    // ...
  },
```

If you're linking the `ui` package, you'll also need to modify `vite.config.ts`
to allow vite to load external files:

```ts
import { defineConfig } from 'vite';
import motionCanvas from '@saranatour1/vite-plugin';

export default defineConfig({
  server: {
    fs: {
      // let it load external files
      strict: false,
    },
  },
  plugins: [motionCanvas()],
});
```

This is necessary because the editor styles are loaded using the `/@fs/` prefix
and since the linked `ui` package is outside the project, vite needs permission
to access it.

Then run `npm install` in to apply the changes and that's it.

You can use the same technique to test out any custom package you're working on.

## Contributing

Read through our [Contribution Guide](./CONTRIBUTING.md) to learn how you can
help make Motion Canvas better.

[authenticate]:
  https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry#authenticating-with-a-personal-access-token
[template]: https://github.com/motion-canvas/project-template#using-the-template
[discord]: https://chat.motion-canvas.io
[docs]: https://motion-canvas.io/docs/quickstart
