# Marfa for Chrome

A Chrome extension, Manifest V3, that saves pages, links and images into the owner's own Marfa and highlights on pages. It is built with [WXT](https://wxt.dev) and TypeScript, and talks to Marfa over HTTP through `@withmarfa/client`, the TypeScript client generated from the server's API document. There is no local copy of the owner's data.

## What the extension promises

These hold for every change. A change that breaks one is a defect, whatever else it does.

- **Chrome only.** No Firefox, Safari or Edge build, and no code paths for them.
- **It sends nothing about the owner anywhere but their Marfa, apart from Chrome sync.** Settings (each kind's type, tags, fixed values and templates, and the types pages were saved as) are kept in `chrome.storage.sync`, which Chrome copies to the owner's other computers through their Google account when Chrome sync is on. Nothing else leaves for anywhere but their Marfa: no telemetry, no analytics, no AI service, and no font or script from a CDN. The only other requests are for images the page itself names (its preview image or icon, for the popup's header, and an image the owner saves), made at the owner's action with no credentials and no referrer, through `lib/page-fetch.ts` alone. The worker's request refuses a redirect, and a local or private address unless the tab is on one. When it fails, the same request made inside the page follows a redirect under Chrome's rules for the page, and the worker keeps nothing from it that landed on a local or private address unless the tab is on one. `test/sends-only-to-marfa.test.ts` builds the extension and fails when the bundle names a host it could send to (with or without its scheme, or with the host joined on at run time), when the source sends or loads a resource from anywhere but the calls allowed for it, or when the manifest asks for host access or permissions it does not need.
- **It reads a page only at the owner's action, or to paint its highlights there,** by injecting `page-metadata.js`, `page-selection.js` and `page-article.js` with `chrome.scripting.executeScript` under `activeTab`. A content script's request for its page's highlights injects `page-metadata.js` again, into the top frame of the tab it came from, to find the page's canonical address. A context menu click and ⌃⇧H (Highlight Selection) also inject `findTarget` and `drawPill` (`lib/pill.ts`), which find what was clicked or selected and draw the pill that says how the save went. The one content script that stays on a page is the highlighter, `page-highlighter.js`: the worker registers it for every `http` and `https` page's top frame only while access to all sites is granted and either Show highlights on pages is on, or Show the bar when you select text is on with the Highlight kind on (`lib/registration.ts`), and unregisters it otherwise. Without that access it runs only when the owner clicks the toolbar button, Highlight in the context menu or ⌃⇧H, under `activeTab`. In an Incognito tab it does nothing until the owner's action there has the worker paint, and stops when the tab moves in place (`lib/page-run.ts`). On every page it runs in, it asks the worker for that page's highlights, so the owner's Marfa is asked whether the page is saved, by its address with the query. It reads the page's text only to find its highlights again, and sends the worker nothing of the page but the owner's own highlights from the bar; the worker finds the page by the address Chrome gives. The page shares `CSS.highlights`, so while a saved page is open it can see which of its passages are highlighted, and in which color. It reads Settings' Highlights section from `chrome.storage.sync` and follows its changes without a reload. Defuddle reads the article with `parse()` alone, which reads only the page; `build/defuddle-without-hosts.ts` builds it without the extractors and lines that name another host, and stops the build when one of those lines changes.
- **Its settings live in the extension,** in `chrome.storage.sync`, never in Marfa. Sign-in tokens live in `chrome.storage.local` only, never `sync`, beside the digests of the article text the extension wrote (`written.ts`), and the service worker closes `local` to content scripts at every start (`setAccessLevel` with `TRUSTED_CONTEXTS`; Chrome keeps the level across restarts) and answers nothing until it has.
- **Nothing depends on Marfa Browser or any other app.** Whatever the extension needs from Marfa, Marfa offers every app; when it lacks something, that is a change to Marfa, not a private path here.

### Content scripts

Content scripts run inside web pages, so the service worker treats what they send as untrusted. `lib/router.ts` enforces the first two rules, and `test/router.test.ts` checks them; `lib/worker.ts` and `lib/highlights.ts` enforce the third, and `test/worker.test.ts` and `test/highlights.test.ts` check it.

- **Their own small set of messages,** each about the highlights of the page the script is in: `page-highlights`, `add-highlight`, `change-highlight` and `delete-highlight`. A content script's message is accepted only when `sender.id === runtime.id`, from a tab's top frame (`sender.frameId === 0`, with `sender.tab.id` set) on an `http` or `https` page, and only if its kind is in `FROM_CONTENT_SCRIPTS`. That set never holds `begin`, `finish`, `disconnect`, `change-address` or any message that answers a token: those are for the extension's own pages.
- **The page's address comes from Chrome,** from `sender.tab.url` (which moves with `history.pushState`, while `sender.url` stays the address the page loaded at) when it is on the same origin as `sender.url`, else from `sender.url`, never from the message. The router hands `answer` the message and, for a content script only, the tab ID and that address. The worker reads the page's canonical address from that tab again, keeps it only on the same host, finds the saved page at those addresses, and treats the page as not saved once the tab shows another page.
- **A content script writes only highlights of the page saved at that address.** A new highlight is `excerpt-of` that page; an ID already taken answers only when it is a highlight of that page. A change, of color or note alone, and a delete are made only after Marfa says the item is a highlight `excerpt-of` that page. The worker checks each message's shape first (`readNewHighlight`, `readHighlightChange`). Every other write starts from the owner's gesture handled in the service worker: the toolbar button, a context menu item, a keyboard command, or the extension's own popup. The highlighter sends a write only from an event Chrome marks `isTrusted`: a press on its bar or card, which live in a closed shadow root the page can't reach, in the top layer. It shows the bar only for a selection that changed after the owner's own press of the pointer or a key, never for one a script made.
- **No door from outside:** no `runtime.onMessageExternal` listener and no `externally_connectable` in the manifest.

## Conventions

- Use American English, scoped Conventional Commits, and Prettier with single quotes at 100 characters. Code comments follow [Comments](#comments).
- Words people read follow the Writing section of Apple's Human Interface Guidelines, and use the design's words where the design has them: title case on buttons, sentence case on titles and text.
- Work on a branch and reach `main` through a pull request.
- Make worktrees in `.claude/worktrees/` (`git worktree add .claude/worktrees/<name> -b <branch> origin/main`). Once the work is merged, remove the worktree and its local branch (`git worktree remove`, then `git branch -D`, because git sees a squash-merged branch as unmerged) and run `git pull --ff-only` on `main`. If git refuses a removal, report it rather than forcing it.
- Use pnpm with the committed lockfile, as WXT's own projects do.
- Import every API explicitly. WXT's auto-imports are off (`imports: false` in `wxt.config.ts`), so a name's origin is always on the page.

## Layout

- `entrypoints/`: what WXT builds into the extension.
  - `background.ts`: the service worker. It holds the one `Session` and answers the pages' messages (`lib/messages.ts`, through `lib/router.ts`, with the answers in `lib/worker.ts`). It also keeps the context menu and handles its clicks, registers the highlighter, and tells it to read its page again after a save or a lookup in that tab, after a highlight changes in another tab on the same page, and when the tab's address changes.
  - `connect/`: the Connect page, in a tab, in the style of Marfa's own pages: connect, Sign In Again and You're connected.
  - `settings/`: Settings (`options_ui`), in the style of Marfa Browser's settings. Account, Items, Highlights and Shortcuts are on one page; each kind of item opens its own page (`kind-page.ts`) at a hash route. `build.ts` holds the DOM helpers.
  - `popup/`: the popup that saves the tab's page and edits it once saved, opened by the toolbar button and ⇧⌘S. It opens Connect in a tab when no Marfa is connected. Every write is a message to the worker.
  - `page-metadata.ts`, `page-selection.ts` and `page-article.ts`: the scripts injected into a page to read it, built as `/page-metadata.js`, `/page-selection.js` and `/page-article.js`.
  - `page-highlighter.ts`: the highlighter, built as `/page-highlighter.js`. Run again in the same page, it has the one already running read the page again, so a page is never painted twice.
- `lib/`: the extension's logic, in plain modules the tests reach.
  - Connecting: `session.ts` keeps the connection and its tokens, `oauth.ts` talks to Marfa's OAuth endpoints, `connect-flow.ts` runs connecting from a page, `scopes.ts` says what the extension asks for and what a scope lets it write.
  - The worker: `router.ts` decides which sender may ask the worker what, `worker.ts` says what the worker answers each request, `keep-alive.ts` keeps the worker running until an answer is done, for up to five minutes (Chrome stops it after 30 seconds once no page awaits the reply, as after the popup closes, and after five minutes on one request), `marfa.ts` sends one request to the owner's Marfa and reads a refusal as a problem (`problems.ts`), and a 401 as a lapsed sign-in only when `Session` lapsed it.
  - Writing: `lookup.ts` finds a page by its addresses across the types pages were saved as (`types-used.ts`, which also remembers for the browser session the types a Marfa lacks); `save.ts` saves a page, a link or an image, reads a saved page, and moves it to the Bin, 20 items at a time, and back; `highlights.ts` makes, lists, changes and deletes a page's highlights, says which go to the Bin with it and which come back with Restore, and checks what a content script sends; `edit.ts` changes one field of a saved page, one write at a time for each item (`serial.ts`), reading again after a version conflict; `retype.ts` turns Article text on or off as a change of type, and clears the text only while it is exactly what `written.ts` recorded the extension writing (a SHA-256 digest for each of the newest 1,000 items, in `chrome.storage.local`, so never synced), leaving any other text as the owner's; `image.ts` gets an image's bytes; `pickers.ts` lists collections and tags; `icon.ts` keeps each tab's toolbar icon, looking a page up unasked only with access to all sites and never in an Incognito tab; `uuid.ts` makes the IDs a save sends, so sending again can't make a second item.
  - Saving: `settings.ts` keeps each kind's settings in `chrome.storage.sync`, one key per kind; `sources.ts` lists the values a field can come from and the fields that are locked; `types.ts` resolves Marfa's types and says which suit each kind; `mapping.ts` turns a kind's settings and the page values into an item, and describes the kinds to Settings; `template.ts` renders a field's template.
  - The popup: `draft.ts` keeps each tab's unsaved form in `chrome.storage.session`, says when a draft gets a new ID, and turns Save's answer into what the form shows and the edits made while it saved; `live-edit.ts` sends each edit to a saved page to the worker as it is made, which runs one item's edits in turn, and keeps a failed one for Try Again; `refusal.ts` turns a problem into the foot's words and button; `highlight-list.ts` says what the list of highlights shows and what Move to Bin says, with Try Again for highlights a later batch left out of the Bin; `keys.ts` says when Return saves; `tags.ts` suggests the owner's tags; `saved-when.ts` says when the page was saved; `auto-close.ts` closes the popup after Save unless the owner moves; `picture.ts` gets the header picture's bytes through the worker.
  - Settings: `settings-view.ts` holds what the Settings pages show and how a choice changes a kind's settings, `later.ts` writes typed settings after a pause, and `glyphs.ts` draws the design's icons.
  - The context menu and ⌃⇧H: `menu.ts` says which items each setting offers, where, and what a click or ⌃⇧H asks for; `menu-save.ts` saves what was clicked, Save Page and Highlight with the tab's popup draft (Highlight saves the page with its highlight when the page isn't saved yet), ignores Save Image again while that image saves and Highlight again while the tab's highlight saves, and chooses the pill's words; `pill.ts` holds the two functions injected into the page.
  - Reading a page: `page-read.ts` decides which pages can be read and runs the page scripts; `page-values.ts` reads a page's metadata, `selection.ts` the owner's selection as Markdown with its anchor, `anchor.ts` describes a passage as a text-quote anchor and finds it again (after the Hypothesis client, with its BSD notice), `article.ts` its article through Defuddle, and `dates.ts` the dates pages write; `page-fetch.ts` makes the one request for an image the page names, from the worker or inside the page.
  - On the page: `highlighter.ts` runs the highlighter: it loads the page's highlights, paints them, reads the page again after it changes, offers the bar and the card, and sends their writes to the worker, one at a time for each highlight; it adds the page's `::highlight` rules only while something is painted; `painter.ts` paints highlights with the CSS Custom Highlight API (one `Highlight` a color in `CSS.highlights`, so the page's DOM is never touched), finds them again as the page changes, and says which one a click is on (`highlightsFromPoint`, or the caret position where that finds nothing, as under an emulated device scale factor); `highlight-colors.ts` holds each color's fill and underline, light and dark; `on-page.ts` draws the bar, Saved, the card and the note marks in a closed shadow root whose host is a manual popover, raised to the top of the top layer each time it is drawn, with its `:host` styles `!important` so the page's own can't move or hide it, following the system's appearance; `bar.ts` says when the bar shows and where the bar and the card go; `budget.ts` limits how often a changing page is read again; `registration.ts` says when the highlighter is registered for every page and keeps `chrome.scripting`'s registration so; `page-run.ts` starts the highlighter in its page, and in an Incognito tab only when asked.
- `build/`: Vite plugins for the build. `defuddle-without-hosts.ts` builds Defuddle without the code that names other hosts (`lib/defuddle-extractors.ts` holds the extractors it keeps); `chrome-utf8.ts` escapes the Unicode noncharacters minifiers write out, since Chrome refuses to inject a file that holds one.
- `assets/pages.css`: parts of Marfa's own page stylesheet, copied as they are (see its first lines). Prettier leaves it alone.
- `public/`: copied into the build as it is. `icon/` holds the toolbar and store icons, made from the Marfa mark (flat, Sky), and `icon/saved/` the toolbar icon with its tick, for a saved page.
- `test/`: Vitest tests. `e2e/`: the end-to-end tests against a real Marfa, of connecting, of saving, of the popup, of the context menu, of highlights, of highlights on the page and of the owner's flows from end to end, and the script that draws the design's frames on real pages (`e2e/README.md`). `browser.ts` and `page-parts.ts` hold what they share.
- `scripts/`: the CI change classifier, the pull request description check and the report of a failure on `main`, each with its test.

## Connecting and signing in

- **The owner types their Marfa's address on the Connect page.** The page asks Chrome for that address as an optional host permission first, inside the click, because Chrome asks only during a user gesture, which lasts about five seconds. The extension holds no host access at install. When an `http` address answers discovery with a redirect, the worker tries the same address over `https`, asking for that address first when Chrome hasn't granted it, as it does for an issuer elsewhere. Once the Marfa answers at `https`, the page gives back the `http` access it was granted for this attempt. A Marfa that serves plain `http` (on this computer or the local network) works as it is.
- **Marfa's own approval runs in `chrome.identity.launchWebAuthFlow`, from the page**, which stays open while the owner signs in. The service worker discovers the endpoints from the address (`/.well-known/oauth-authorization-server`), registers a native public client with `software_id` `so.marfa.chrome` and the return address `https://<extension ID>.chromiumapp.org/`, and makes the PKCE verifier and `state`. It keeps them in `chrome.storage.session` until the page hands back where Marfa sent the browser, then checks `state` and `iss` and exchanges the code.
- **Every token use goes through the service worker.** Tokens live in `chrome.storage.local` only. `Session.accessToken` refreshes a token within a minute of its expiry under the Web Lock `marfa-tokens`, held across reading, refreshing and saving, so callers in every context share one refresh: Marfa ends the whole chain when a refresh token is used twice.
- **Only Marfa's own refusal lapses the sign-in:** a JSON `400 invalid_grant` or `401 invalid_client` with Marfa's contract header (`marfaRefused` in `lib/oauth.ts`). The address stays, and the Connect page offers Sign In Again; `invalid_client` also forgets the client, so the next sign-in registers a new one. Any other answer (a proxy's 407, a 429 or 403 from a service in front of Marfa, a captive portal's page, a server error) and no answer at all keep the tokens and read as unreachable, since sending the same refresh token again can lose nothing that wasn't lost already.
- **Sign In Again keeps the client,** also when the owner closes the window. Marfa shows an unknown client an error page instead of sending the browser back, so before it opens the window the worker asks Marfa whether it still knows the client (`clientKnown`: a revocation request naming no token, which Marfa judges by the client first) and registers a new one only on `invalid_client`.
- **One more type** (Allow in Marfa) signs in again with the same client, asking for what is granted plus `<type>:write` (`Session.begin({ purpose: 'more' })`). Marfa offers the added scope on its approval page.
- **Disconnect** revokes at Marfa's `revocation_endpoint`, forgets the tokens, gives back the address's host access (access to all sites, if allowed, stays), and keeps the address for the next Connect. It says Marfa confirmed only when Marfa accepted the revocation of a refresh token: revoking an access token ends that token but keeps the approval.
- **Access to all sites** (Settings, Account) turns off with `permissions.remove`, which in Chrome also removes every granted pattern `<all_urls>` contains, the Marfa address's among them. The same click then asks for the address again (`removeAllSites` in `lib/page-deps.ts`); Chrome grants a pattern the extension removed itself without a prompt.
- **Change Address** (Settings, Account) is for a Marfa that moved. It tries to revoke at the old address, forgets the tokens and the address, gives back the old address's host access, and opens the Connect page with the field empty. Settings says so when the old address did not confirm the revocation, as Disconnect does. The old tokens go nowhere but the old address's `revocation_endpoint`.

## Commands

```sh
pnpm install
pnpm dev                # development build with reload, in .output/chrome-mv3-dev
pnpm build              # .output/chrome-mv3, which Chrome loads unpacked
pnpm typecheck          # tsc
pnpm lint               # ESLint
pnpm format:check       # Prettier
pnpm test               # vitest run; builds the extension once for the bundle check
pnpm test:e2e           # the end-to-end test of connecting against a real Marfa, after pnpm build (e2e/README.md)
pnpm test:e2e:save      # the same for saving
pnpm test:e2e:popup     # the same for the popup
pnpm test:e2e:menu      # the same for the context menu
pnpm test:e2e:highlight # the same for highlights
pnpm test:e2e:on-page   # the same for highlights on the page: painting, the bar and the card
pnpm test:e2e:flows     # the same for the owner's flows: an owner type, Marfa blocked, Chrome started again
pnpm test:e2e:frames    # draws the design's frames on real web pages into MARFA_E2E_SCREENSHOTS
```

- `wxt.config.ts` writes the manifest. Its `key` fixes the extension ID for every install from source (README, "The extension ID"). Nobody holds the matching private key, so nothing can be packed as this ID; the Chrome Web Store will assign its own.
- TypeScript stays on 6 until `typescript-eslint` supports 7.

## Testing

- Unit tests in `test/` run in Node with WXT's Vitest plugin, which provides an in-memory `browser` (`@webext-core/fake-browser`), storage included. `Session` takes its storage, `fetch`, locks and clock as arguments, so its tests use `test/fakes.ts` and Node's own `navigator.locks`.
- Keep decisions in plain functions that take what they need, so they can be tested without a browser.
- Code that reads a `Document` is tested in jsdom: start the file with `// @vitest-environment jsdom`.
- `test/fixtures/types.ts` is a real `GET /types` from a test Marfa at the client's version, with a plugin's types included and `description` and `guidance` left out. Regenerate it the same way when the client version moves.
- After a change to connecting, signing in or the session, run `pnpm test:e2e` against a throwaway Marfa, and after a change to saving, `pnpm test:e2e:save`, after a change to the popup, `pnpm test:e2e:popup`, after a change to the context menu, `pnpm test:e2e:menu`, after a change to highlights, `pnpm test:e2e:highlight`, and after a change to the highlighter, `pnpm test:e2e:on-page`. Before a release, run every suite, `pnpm test:e2e:flows` among them, and `pnpm test:e2e:frames`, and put its screenshots beside the design's frames. None runs in CI.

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
- **Tokens.** Flag a token written anywhere but `chrome.storage.local`, sent anywhere but the owner's Marfa, or shown, logged or put in a URL, and anything that opens `chrome.storage.local` to content scripts again.
- **Content scripts.** Flag a change that breaks a rule in [Content scripts](#content-scripts).
- **One refresh.** Flag a token read or refreshed outside `Session`, or a refresh outside the `marfa-tokens` lock, or a new token saved after the lock is released.
- **The gesture.** Flag an `await` before `chrome.permissions.request` in a click handler, apart from the removal in `removeAllSites`, which must finish before the request.
- **Settings in Marfa.** Flag an extension setting stored in Marfa.
- **Another app.** Flag anything that depends on Marfa Browser or another app being installed.
- **Untested logic in a page.** Flag a decision about data, such as what to send or how to read a refusal, written inside a page script (`entrypoints/*/main.ts`) where no test can reach it.
- **Words.** Flag words people read that break the Writing section of Apple's Human Interface Guidelines or differ from the design's words.
- **Comments.** Flag a comment that [Comments](#comments) bans, and an explanation added to answer a review: the answer belongs in the pull request.
- **Stale instructions.** Flag a change that leaves this file or a comment untrue, and fix it in the same pull request.
