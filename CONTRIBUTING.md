# Contributing to Motion Canvas

This is an initial version of the Contribution Guide. Feel free to discuss it
and suggest any changes on [our discord server][discord].

## Code of Conduct

Before contributing to the project, please read our
[Code of Conduct](./CODE_OF_CONDUCT.md).

## Reporting a bug

Before you submit an issue, please search [the issue tracker][issues]. An issue
for your problem might already exist and the discussion might inform you of
workarounds readily available.

You can file new issues by [selecting an issue template][new-issue] and filling
out the necessary information.

## Proposing a Change

If you intend to change the public API, make any non-trivial changes to the
implementation, or create brand-new guides in the documentation, make sure to
[create an issue][new-feature] first. This will let us discuss a proposal before
you put significant effort into it. After a proposal has been discussed it may
receive the [`c-accepted`][label-accepted] label indicating that it's ready to
be implemented.

If you're only fixing a bug or a typo, it's fine to submit a pull request right
away without creating an issue, but make sure it contains a clear and concise
description of the bug.

## Working on Issues

Before you start working on an issue make sure that it has been accepted
(indicated by a [`c-accepted`][label-accepted] label) and that no one has
claimed it yet. Otherwise, you may duplicate other people's efforts. If somebody
claims an issue but doesn't follow up for more than two weeks, it’s fine to take
it over, but you should still leave a comment. You should also leave a comment
on any issue you're working on, to let others know.

## Semantic Versioning

Motion Canvas follows [semantic versioning][semver].

## Making a Pull Request

1. Fork the motion-canvas/motion-canvas repo.
2. In your forked repo, create a new branch for your changes:
   ```shell
   git checkout -b my-fix-branch main
   ```
3. Update the code.
4. Commit your changes using a **descriptive commit message** that follows the
   [Angular Commit Message Conventions][commit-format]. We strongly discourage
   using AI to generate commit descriptions. If you believe the description is
   not worth writing then it's probably not necessary.
   ```shell
   git commit --all
   ```
   When committing the changes, our git hooks should automatically format and
   lint the staged files with `vp check --fix`. If, for some reason, hooks are
   not supported in your working environement, you can run these tools using
   `vp fmt` and `vp lint --fix` respectively. A clone made before the move from
   Husky to Vite+ hooks still has `core.hooksPath` set to `.husky/_`, so no hook
   runs in it. Run this once in such a clone:
   ```shell
   vp hooks enable --replace-husky
   ```
   To skip the hooks for one command, set `VP_GIT_HOOKS=0`, for example
   `VP_GIT_HOOKS=0 git commit`.
5. Push your branch to GitHub:
   ```shell
   git push origin my-fix-branch
   ```
6. In GitHub, send a pull request to [the main branch][main] and **request a
   review** from [aarthificial](https://github.com/aarthificial).

### Going through verification

After you made a pull request, a GitHub workflow will be dispatched to verify
it. There are a few checks that can fail:

| Check name           | Description                                                                                                                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Commit name`        | The commit message doesn't follow the [Angular Commit Message Conventions][commit-format]. You can ignore this check since maintainers can modify your commit message before merging, but make sure to follow the conventions in the future.                      |
| `Lint`               | Linting has failed. Run `vp lint` locally to list the problems.                                                                                                                                                                                                   |
| `Code&nbsp;style`    | The code is not correctly formatted. Run `vp fmt` locally to fix the formatting issues.                                                                                                                                                                           |
| `Build`              | The build process failed. Run `vp run --filter "@saranatour1/*" build` locally to see the errors.                                                                                                                                                                 |
| `Type&nbsp;check`    | The docs or the E2E tests have type errors. Build the packages first, then run `vp run --filter "@motion-canvas/*" typecheck` locally to list them.                                                                                                               |
| `Unit&nbsp;tests`    | Unit tests failed. Run `vp run --filter "@saranatour1/*" test` locally to see which tests are failing and fix them. The `core` and `2d` tests run in headless Chromium. Install it first with `vp -C packages/core exec playwright install --with-deps chromium`. |
| `E2E&nbsp;(browser)` | End-to-end tests failed in Chromium, Firefox or WebKit. Run `E2E_BROWSER=<browser> vp run e2e:test` locally to see the errors. Install the browsers first with `vp -C packages/e2e exec playwright install --with-deps`.                                          |
| `Documentation`      | The documentation website failed to build. Run `vp run docs:build` locally to see the errors.                                                                                                                                                                     |

### Addressing review feedback

1. Make required updates to the code.
2. Create a fixup commit and push it to your GitHub repo:
   ```shell
   git commit --all --fixup HEAD
   git push
   ```

## Using generative AI

Using generative AI to help you write code and documentation is allowed, but use
it to enhance your work, not replace it. Pull requests that are a mindless copy
of the output of an AI model will be rejected.

## Getting the _Contributor_ Discord role

After one of your pull requests has been merged, you can receive the
_Contributor_ role on [our discord server][discord]. To do that, create a
[secret gist][gist] on GitHub and DM one of the server moderators with the link.
This will let us verify that you're the author of the pull request.

## Attribution

This Contribution Guide was partially inspired by [React][react] and
[Angular][angular].

[semver]: https://semver.org/
[discord]: https://chat.motion-canvas.io
[semantic-release]:
  https://semantic-release.gitbook.io/semantic-release/support/faq#can-i-set-the-initial-release-version-of-my-package-to-0.0.1
[main]: https://github.com/motion-canvas/motion-canvas/tree/main
[issues]: https://github.com/motion-canvas/motion-canvas/issues
[new-issue]: https://github.com/motion-canvas/motion-canvas/issues/new/choose
[new-feature]:
  https://github.com/motion-canvas/motion-canvas/issues/new?template=feature_request.md
[commit-format]:
  https://github.com/angular/angular/blob/main/CONTRIBUTING.md#commit
[angular]: https://github.com/angular/angular/blob/main/CONTRIBUTING.md
[react]: https://reactjs.org/docs/how-to-contribute.html
[label-accepted]:
  https://github.com/motion-canvas/motion-canvas/labels/c-accepted
[gist]: https://gist.github.com/
