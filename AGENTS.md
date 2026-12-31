# Marfa for Chrome

A Chrome extension, Manifest V3, that saves pages, links and images into the owner's own Marfa and highlights on pages. It is built with [WXT](https://wxt.dev) and TypeScript, and talks to Marfa over HTTP through `@withmarfa/client`, the TypeScript client generated from the server's API document. There is no local copy of the owner's data.

## What the extension promises

These hold for every change. A change that breaks one is a defect, whatever else it does. The README's Privacy section makes the same promises to the owner.

- **Chrome only.** No Firefox, Safari or Edge build, and no code paths for them.
- **It sends nothing about the owner anywhere but their Marfa, apart from Chrome sync.** No telemetry, no analytics, no AI service, and no font or script from a CDN. Settings, with the types pages were saved as, are in `chrome.storage.sync`, which Chrome copies to the owner's other computers through their Google account when sync is on.
- **The only other requests are for images the page itself names,** through `lib/page-fetch.ts` alone: its preview image or icon, and an image the owner saves.
  - They are made at the owner's action, with no credentials and no referrer.
  - The extension never asks for an address it can tell is local or private unless the tab is on one. The worker refuses a redirect, because each hop would be requested before its address could be checked. The fallback request inside the page follows one, and the worker keeps nothing that landed on such an address.
- **`test/sends-only-to-marfa.test.ts` holds the build to this:** the hosts the bundle names, the calls that may send, and the manifest's permissions. Never weaken it to pass.
- **It reads a page only at the owner's action, or to paint its highlights there.**
  - The scripts that read a page are injected, under `activeTab`. The worker also reads a page's canonical address when that page's highlighter asks for its highlights.
  - The highlighter is the one content script that stays on a page. It is registered for every page only while the owner allows access to all sites and a setting needs it (`lib/registration.ts`). Otherwise it runs only in a tab where the owner acts: the toolbar button, the context menu or ⌃⇧H.
  - In an Incognito tab nothing is read or looked up until the owner acts there, and the highlighter stops when the tab moves in place.
  - On every page it runs in, the owner's Marfa is asked whether the page is saved, by its address with the query.
  - The highlighter reads the page's text only to find highlights again, and sends the worker nothing of the page but the highlights the owner makes.
  - The page shares `CSS.highlights`, so it can see which passages of a saved page are highlighted, and in which color.
- **Reading an article asks no other host.** Use Defuddle's `parse()` alone, which reads only the page. `build/defuddle-without-hosts.ts` removes the parts of Defuddle that name another host, and stops the build when an upgrade changes one of those lines, so that the new code is read before it ships.
- **Its settings live in the extension,** in `chrome.storage.sync`, never in Marfa.
- **Sign-in tokens live in `chrome.storage.local` only,** never `sync`. So do the digests of the article text the extension wrote (`lib/written.ts`).
- **Article text the extension did not write is the owner's.** Turning Article text off clears the text only while it is exactly what the extension recorded writing.
- **Nothing depends on Marfa Browser or any other app.** Whatever the extension needs from Marfa, Marfa offers every app; when it lacks something, that is a change to Marfa, not a private path here.

### Content scripts

Content scripts run inside web pages, so the service worker treats what they send as untrusted. `lib/router.ts`, `lib/worker.ts` and `lib/highlights.ts` enforce these rules, and their tests check them.

- **Their own small set of messages,** `FROM_CONTENT_SCRIPTS`, each about highlights of the page the script is in or was shown, and accepted only from the top frame of an `http` or `https` page. The set never holds a message that signs in, disconnects, changes the address or answers a token: those are for the extension's own pages.
- **The page's address comes from Chrome, never from the message.** `sender.url` stays the address the page loaded at after `history.pushState`, so the router uses `sender.tab.url` when it is on the same origin. The worker reads the canonical address from the tab itself, keeps it only on the same host, and treats the page as not saved once the tab shows another page.
- **A content script writes only highlights of a page its document was shown.** The worker checks each message's shape, adds only to the page the tab shows, and changes or deletes an item only after Marfa says it is a highlight `excerpt-of` a page `lib/shown-pages.ts` remembers, by item ID alone, for Chrome's `sender.documentId`. That record goes when the tab closes or another document in it is shown a saved page. A change covers color and note alone.
- **Every other write starts from the owner's gesture handled in the service worker:** the toolbar button, a context menu item, a keyboard command, or the extension's own popup.
- **A page can't act as the owner.** The highlighter writes only on an event Chrome marks `isTrusted`, from a bar and card in a closed shadow root in the top layer. It shows the bar only for a selection that changed after the owner's own press of the pointer or a key, never for one a script made.
- **No storage.** `local` and `sync` are open to content scripts by default, so the worker closes them at every start and answers nothing until it has. Chrome closes `session` itself. What the highlighter needs from Settings comes from the worker.
- **No door from outside:** no `runtime.onMessageExternal` listener and no `externally_connectable` in the manifest.

## Conventions

- Use American English, scoped Conventional Commits, and Prettier with single quotes at 100 characters. Code comments follow [Comments](#comments).
- Words people read follow the Writing section of Apple's Human Interface Guidelines, and use the design's words where the design has them: title case on buttons, sentence case on titles and text.
- Work on a branch and reach `main` through a pull request.
- Make worktrees in `.claude/worktrees/` (`git worktree add .claude/worktrees/<name> -b <branch> origin/main`). Once the work is merged, remove the worktree and its local branch (`git worktree remove`, then `git branch -D`, because git sees a squash-merged branch as unmerged) and run `git pull --ff-only` on `main`. If git refuses a removal, report it rather than forcing it.
- Use pnpm with the committed lockfile.
- Import every API explicitly. WXT's auto-imports are off, so a name's origin is always on the page.

## Layout

- `entrypoints/`: the service worker (`background.ts`), the Connect, Settings and popup pages, and the scripts injected into a page.
- `lib/`: the logic, in plain modules the tests reach. The worker holds the one `Session`, and every write from a page is a message to it.
- `build/`: the Vite plugins the build depends on.
- `assets/pages.css`: parts of Marfa's own page stylesheet, copied as they are. Change it only to follow that file.
- `store/`: the Chrome Web Store listing and its screenshots, kept ready and not submitted.
- `e2e/`: the end-to-end tests against a real Marfa. `e2e/README.md` says what each checks, how to run it and what it can't check.

## Saving and highlights

- A save sends the ID the extension made for the item, so sending it again can't make a second item.
- Edits to one item run one at a time, and an edit refused for its version reads the item again first.
- The toolbar icon looks a page up unasked only with access to all sites, and never in an Incognito tab.
- Painting a highlight never changes the page's DOM: `lib/painter.ts` uses the CSS Custom Highlight API.

## Connecting and signing in

- **The OAuth calls are the client's:** `readAuthorizationServer` and `createSignIn` in `@withmarfa/client` read the metadata, register, make the approval's address, and exchange, refresh and revoke. `Session` keeps what they answer, holds the lock, and decides what the owner sees.
- **Ask for host access first, inside the click.** Chrome asks only during a user gesture, which lasts about five seconds. The extension holds no host access at install.
- **An `http` address that redirects is tried at `https`,** which needs its own host access, so it takes a second click. A Marfa that serves plain `http`, on this computer or the local network, works as it is.
- **Access an attempt was granted is given back unless the attempt connects,** apart from access the connection there already needs.
- **`launchWebAuthFlow` runs from the page,** which stays open while the owner signs in. The worker keeps the client's request, with the PKCE verifier and `state`, in `chrome.storage.session`, since Chrome can restart it meanwhile, and removes it before it sends the code.
- **Every token use goes through `Session` in the service worker.** The Web Lock `marfa-tokens` is held across reading, refreshing and saving, because Marfa ends the whole chain when a refresh token is used twice. A token is read together with the address it is for, and goes nowhere else: a request can still be under way at the old address when a sign-in at a new one ends.
- **Only Marfa's own refusal lapses the sign-in** (`ENDED` in `lib/session.ts`): the client's `SignInRefusedError` with `invalid_grant` or `invalid_client`. An answer without Marfa's contract header may come from a proxy, a captive portal or a service in front of Marfa, so the client throws `SignInInterruptedError` for it, which keeps the tokens and reads as unreachable, as no answer does. Sending the same refresh token again is safe there.
- **Sign In Again keeps the client.** Marfa shows an unknown client an error page instead of sending the browser back, so the worker asks Marfa whether it still knows the client before it opens the window, and registers a new one only on `invalid_client`.
- **Sign In Again and Allow in Marfa read the metadata again.** When the Marfa names another address, nothing is asked there until the owner allows it: the page names it, and the next click asks Chrome for it and signs in there. Settings forgets the address it named once the connection is gone or at another address. Until the sign-in there succeeds the connection stays as it was. Then the old address's access is given back, unless it covers the new address or all sites are allowed.
- **Allow in Marfa** (one more type) signs in again with the same client, asking for what is granted plus `<type>:write`.
- **Disconnect** revokes at Marfa, forgets the tokens, gives back the host access to every port of the address's host, because a move that changed only the port leaves the old pattern, and keeps the address for the next Connect. Access to all sites, if allowed, stays. It says Marfa confirmed only when Marfa accepted the revocation of a refresh token: revoking an access token keeps the approval.
- **Change Address** is for a Marfa whose old address no longer answers, or for another Marfa. It does what Disconnect does and forgets the address too. The old tokens go nowhere but the old address's `revocation_endpoint`, and Settings says so when that address did not confirm.
- **Turning off access to all sites removes the Marfa address's access too,** because `permissions.remove` takes every granted pattern `<all_urls>` contains. The same click asks for the address again, which Chrome grants without a prompt (`removeAllSites` in `lib/page-deps.ts`).

## Commands

```sh
pnpm install
pnpm dev                # development build with reload, in .output/chrome-mv3-dev
pnpm build              # .output/chrome-mv3, which Chrome loads unpacked
pnpm typecheck          # tsc
pnpm lint               # ESLint
pnpm format:check       # Prettier
pnpm test               # vitest run; builds the extension once for the bundle check
pnpm vitest run test/session.test.ts   # one test file
```

- `wxt.config.ts` writes the manifest. Its `key` fixes the extension ID for every install from source (README, "The extension ID"). Nobody holds the matching private key, so nothing can be packed as this ID; the Chrome Web Store will assign its own.
- TypeScript stays on 6 until `typescript-eslint` supports 7.

## Testing

- Unit tests in `test/` run in Node with WXT's Vitest plugin, which provides an in-memory `browser` (`@webext-core/fake-browser`), storage included. `Session` takes what it needs as arguments, which `test/fakes.ts` supplies.
- Keep decisions in plain functions that take what they need, so they can be tested without a browser.
- Code that reads a `Document` is tested in jsdom: start the file with `// @vitest-environment jsdom`.
- `test/fixtures/types.ts` is a real `GET /types` from a test Marfa at the client's version, with a plugin's types included and `description` and `guidance` left out. Regenerate it the same way when the client version moves.
- The end-to-end tests need `pnpm build` first and a throwaway Marfa (`e2e/README.md`). None runs in CI. Run the one for what you changed:

  | Change                                       | Command                   |
  | -------------------------------------------- | ------------------------- |
  | Connecting, signing in or the session        | `pnpm test:e2e`           |
  | Saving                                       | `pnpm test:e2e:save`      |
  | The popup                                    | `pnpm test:e2e:popup`     |
  | The context menu                             | `pnpm test:e2e:menu`      |
  | Highlights                                   | `pnpm test:e2e:highlight` |
  | The highlighter: painting, the bar, the card | `pnpm test:e2e:on-page`   |

- Before a release, run them all, with `pnpm test:e2e:flows` and `pnpm test:e2e:frames`, and put the screenshots from `frames` beside the design's frames.

## CI

- The required checks are `Full CI`, the roll-up of `ci.yml`, and `Pull request description`, which fails until the description follows the organization's template. On a draft the roll-up is named `Draft CI`, so `Full CI` stays expected until the pull request is ready.
- `scripts/ci-changes.sh` skips the checks for a change to instructions and docs alone. Never add `paths` to the pull request trigger instead: the required check would stay pending.
- A run that Dependabot starts on a pull request is held: its jobs are skipped, so the required `Full CI` is never reported. To run it, use `gh pr ready --undo <n> && gh pr ready <n>`, or push to the branch. A new job that a pull request can start needs the same condition.
- CodeQL runs on ready pull requests and is not a required check: wait for it to finish green before merging a code change.
- A failed run on `main` opens the issue "Main build failed" or comments on it, and a later passing run closes it. Fix `main` forward.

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
- **Tokens.** Flag a token written anywhere but `chrome.storage.local`, sent anywhere but the owner's Marfa, or shown, logged or put in a URL, and anything that opens `chrome.storage.local`, `sync` or `session` to content scripts again.
- **Content scripts.** Flag a change that breaks a rule in [Content scripts](#content-scripts).
- **One refresh.** Flag a token read or refreshed outside `Session`, or a refresh outside the `marfa-tokens` lock, or a new token saved after the lock is released.
- **The gesture.** Flag an `await` before `chrome.permissions.request` in a click handler, apart from the removal in `removeAllSites`, which must finish before the request.
- **The other promises.** Flag a change that breaks one of [the promises](#what-the-extension-promises), such as a setting stored in Marfa or a dependency on Marfa Browser or another app.
- **Untested logic in a page.** Flag a decision about data, such as what to send or how to read a refusal, written inside a page script (`entrypoints/*/main.ts`) where no test can reach it.
- **Words.** Flag words people read that break the Writing section of Apple's Human Interface Guidelines or differ from the design's words.
- **Comments.** Flag a comment that [Comments](#comments) bans, and an explanation added to answer a review: the answer belongs in the pull request.
- **Stale instructions.** Flag a change that leaves this file or a comment untrue, and fix it in the same pull request.
