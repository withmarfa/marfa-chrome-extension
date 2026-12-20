# Marfa for Chrome

A Chrome extension, Manifest V3, that saves pages, links and images into the owner's own Marfa and highlights on pages. It is built with [WXT](https://wxt.dev) and TypeScript, and talks to Marfa over HTTP through `@withmarfa/client`, the TypeScript client generated from the server's API document. There is no local copy of the owner's data and no sync.

## What the extension promises

These hold for every change. A change that breaks one is a defect, whatever else it does.

- **Chrome only.** No Firefox, Safari or Edge build, and no code paths for them.
- **It sends nothing anywhere except the owner's Marfa.** No telemetry, no analytics, no AI service, no font or script from a CDN, and no request to any third party. `test/sends-only-to-marfa.test.ts` builds the extension and fails when the bundle names a host it could send to (with or without its scheme, or with the host joined on at run time), when the source sends or loads a resource from anywhere but the one call allowed for it, or when the manifest asks for host access or permissions it does not need.
- **Its settings live in the extension,** in `chrome.storage.sync`, never in Marfa. Sign-in tokens live in `chrome.storage.local` only, never `sync`.
- **Nothing depends on Marfa Browser or any other app.** Whatever the extension needs from Marfa, Marfa offers every app; when it lacks something, that is a change to Marfa, not a private path here.

## Conventions

- Use American English, scoped Conventional Commits, and Prettier with single quotes at 100 characters. Code comments follow [Comments](#comments).
- Words people read follow the Writing section of Apple's Human Interface Guidelines, and use the design's words where the design has them: title case on buttons, sentence case on titles and text.
- Work on a branch and reach `main` through a pull request.
- Make worktrees in `.claude/worktrees/` (`git worktree add .claude/worktrees/<name> -b <branch> origin/main`). Once the work is merged, remove the worktree and its local branch (`git worktree remove`, then `git branch -D`, because git sees a squash-merged branch as unmerged) and run `git pull --ff-only` on `main`. If git refuses a removal, report it rather than forcing it.
- Use pnpm with the committed lockfile, as WXT's own projects do.
- Import every API explicitly. WXT's auto-imports are off (`imports: false` in `wxt.config.ts`), so a name's origin is always on the page.

## Layout

- `entrypoints/`: what WXT builds into the extension. `background.ts` is the service worker.
- `public/`: copied into the build as it is. `icon/` holds the toolbar and store icons, made from the Marfa mark (flat, Sky).
- `test/`: Vitest tests.
- `scripts/`: the CI change classifier, the pull request description check and the report of a failure on `main`, each with its test.

## Commands

```sh
pnpm install
pnpm dev            # development build with reload, in .output/chrome-mv3-dev
pnpm build          # .output/chrome-mv3, which Chrome loads unpacked
pnpm typecheck      # tsc
pnpm lint           # ESLint
pnpm format:check   # Prettier
pnpm test           # vitest run; builds the extension once for the bundle check
```

- `wxt.config.ts` writes the manifest. Its `key` fixes the extension ID for every install from source (README, "The extension ID"). Nobody holds the matching private key, so nothing can be packed as this ID; the Chrome Web Store will assign its own.
- TypeScript stays on 6 until `typescript-eslint` supports 7.

## Testing

- Unit tests in `test/` run in Node with WXT's Vitest plugin, which provides an in-memory `browser` (`@webext-core/fake-browser`), storage included.
- Keep decisions in plain functions that take what they need, so they can be tested without a browser.

## CI

- `ci.yml` runs one job, `Check, test and build` (format, lint, typecheck, tests, build, and the CI scripts' own tests), on `ubuntu-latest`, on drafts and ready pull requests alike. The required checks are `Full CI`, the roll-up, and `Pull request description`. On a draft the roll-up is named `Draft CI`, so `Full CI` stays expected until the pull request is ready.
- `scripts/ci-changes.sh` skips the job when every changed path is root `AGENTS.md`, `CLAUDE.md`, `README.md` or `LICENSE`, an agent folder, `docs/`, or a GitHub template. Any other path runs it, and so does a change to the classifier. Never add `paths` to the pull request trigger: the required check would stay pending.
- To rerun a failing step locally, run the same `pnpm` command.
- A run that Dependabot starts on a pull request is held: its jobs are skipped, so the required `Full CI` is never reported. To run it, use `gh pr ready --undo <n> && gh pr ready <n>`, or push to the branch. A new job that a pull request can start needs the same condition.
- `codeql.yml` analyzes the code and the workflows on ready pull requests, on `main` and weekly. It is not a required check: wait for it to finish green before merging a code change.
- A failed run on `main`, of either workflow, opens the issue "Main build failed" or comments on it (`scripts/report-main.sh`); the next passing run closes it once the other workflow's last run on `main` is not red. Fix `main` forward.

## Comments

The code is the source of truth. A comment says only what the code cannot, and when in doubt, it goes.

A comment stays for these reasons only, each in as few lines as it needs:

1. **A constraint from outside:** Chrome's extension platform, WXT, the Marfa server or `@withmarfa/client` as this extension sees them. Check the claim against the version in `pnpm-lock.yaml` or Chrome's current docs before you write it.
2. **A trap the code cannot carry:** an ordering, a race, a lock, a wait or a guard that a competent agent reading only the code would "fix" and break. Try a name, a type or a test first.
3. **A comment a tool reads:** a lint suppression or `@ts-expect-error` with its reason.

So never: narration or restating, history ("previously", "no longer"), issue numbers, people, `TODO` or `FIXME` (file an issue), or a paragraph where one line does.

## Code Review Rules

Report only a problem you can show: name the input, state or step, and what goes wrong. Leave formatting and lint to CI.

- **Sends elsewhere.** Flag any request, script, font, image or other resource that reaches a host other than the owner's Marfa, and any change that weakens `test/sends-only-to-marfa.test.ts` or adds to its list of hosts named only.
- **Permissions.** Flag a manifest permission or host permission the change does not use, and any host access asked for at install instead of when it is needed.
- **Tokens.** Flag a token written anywhere but `chrome.storage.local`, sent anywhere but the owner's Marfa, or shown, logged or put in a URL.
- **Settings in Marfa.** Flag an extension setting stored in Marfa.
- **Another app.** Flag anything that depends on Marfa Browser or another app being installed.
- **Untested logic in a page.** Flag a decision about data, such as what to send or how to read a refusal, written inside a page script where no test can reach it.
- **Words.** Flag words people read that break the Writing section of Apple's Human Interface Guidelines or differ from the design's words.
- **Comments.** Flag a comment that [Comments](#comments) bans, and an explanation added to answer a review: the answer belongs in the pull request.
- **Stale instructions.** Flag a change that leaves this file or a comment untrue, and fix it in the same pull request.
