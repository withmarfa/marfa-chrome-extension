# End-to-end tests

`connect.ts` loads the built extension in Playwright's Chromium, headless, and connects it to a real Marfa. It checks:

- the problems the Connect page names: an empty or unreadable address, a server that isn't a Marfa, an address that doesn't answer, refused access, and a closed approval window;
- an `http` address that redirects, which asks for the `https` address instead;
- connecting and approving on Marfa's own page, then staying signed in after Chrome restarts;
- that a content script can't read the tokens in `chrome.storage.local`;
- one refresh shared by three pages that need a token at the same moment;
- a 429 and an HTML 403 from the token endpoint, which keep the sign-in, and Marfa's own `invalid_grant`, after a reused refresh token and after the approval is revoked, which lapses it;
- Sign In Again, closing its window, and signing in again with the same client;
- asking Marfa for one more type, Disconnect, and Change Address;
- a Marfa that moved, connected at an old address this computer serves: Sign In Again names an old address that doesn't answer, names the new address, and keeps the connection as it was when access is refused or the window is closed; then it signs in there with the same client and gives back the access to every port of the old address's host, having asked the old address only where the Marfa signs in;
- the host access left behind: turning off access to all sites asks for the Marfa's address again, and Disconnect and Change Address give back the address's access but keep access to all sites.

`save.ts` connects the same way, then saves through the service worker, asking it as the popup and the right-click menu will. It serves a page and its images from this computer, and checks:

- reading the page, finding it not saved, and saving it in one item with its note, tier, collection and tags;
- finding it again by another way of writing its address, and answering the saved page when it is saved again;
- an edit after another device changed the item, and three quick edits sent from the same old version;
- Article text on, off and Undo, which change the same item's type and keep the title changed elsewhere;
- Move to Bin and Undo, each also sent again as after a lost answer, and Save Link;
- Save Image for an image on the page's own site, in a `data:` address, and on a site only the page may read; and refusing an SVG and a response that isn't an image;
- Disconnect at the end, which revokes the app.

`popup.ts` drives the popup, opened as `popup.html?tab=<id>` in a tab of its own, since a test can't open Chrome's own popup. It checks:

- the toolbar shortcut, and opening Connect when no Marfa is connected;
- a page it can't save, and a page with no picture and no article;
- the Ready form: the page's picture and word count, tags and their suggestions, and New Collection;
- the draft kept for the tab, restored on reopening, and dropped when the tab goes to another page;
- ⌘↩, which saves once and closes the popup, and moving the pointer, which keeps it open;
- the saved page with its live edits, Article text and Undo (which also remembers the choice), a tag typed without Return saved when its field loses focus, and Move to Bin and Undo, and a page only in the Bin with Restore, after which Save makes a new item;
- closing the popup at once after turning Article text on and adding a tag, or after typing a note, with every change still reaching Marfa;
- what is typed while Save is in flight (Marfa's answer held back for 1.5 seconds), which stays in the form and reaches Marfa;
- a page deleted elsewhere going back to Ready (with `MARFA_E2E_ADMIN_KEY`), an unreachable Marfa with Try Again, for Save and for Move to Bin, and a lapsed sign-in with Sign In Again;
- Disconnect at the end, which revokes the app.

`menu.ts` drives the right-click menu, clicking its items in the worker as Chrome does once the owner chooses one, and reads the pill through its closed shadow root. It checks:

- the items each setting offers: Highlight, Save Link and Save Image go when their kind is off, Save Page always stays, and the items are there again after Chrome restarts;
- that Chrome lists every keyboard command the manifest declares;
- Save Page before connecting, which shows a problem;
- Save Page with the popup's draft, which saves one item with the draft's ID and note, drops the draft and sets the toolbar tick;
- Save Link, with the link's words as the title, and the pill above the link;
- Save Image on the page's own site (from the worker), on a site that lets only the page read it (from inside the page), and on a site that lets nobody read it, which says how to allow it and saves nothing; then, with all sites allowed, the same image from the worker;
- Save Image of a slow image, which shows Saving… above it and then Saved in the same place, and clicked again while it saves makes no second item;
- Disconnect at the end, which revokes the app.

`highlight.ts` makes highlights from ⌃⇧H and the menu's Highlight, which it presses and clicks in the worker, and from the popup. It sends a content script's messages from a function the worker runs in the page's isolated world, so Chrome names the tab and the page as it does for a content script. It checks:

- ⌃⇧H with nothing selected, with words selected in a field or in text being edited, on a PDF, and on a page Chrome keeps from extensions;
- ⌃⇧H on a page not saved yet, which saves the page and the highlight, on the last of three passages that read the same;
- the menu's Highlight on a long article, not saved yet and then saved, across two paragraphs, a line break, a link, a no-break space and an emoji, with the anchor checked against the page's text and the Markdown kept;
- popup Save with a selection, which saves it as the page's highlight;
- the popup's list, in page order;
- a content script's own messages: its page's highlights, a change of color and of note, a delete, and a new highlight sent twice;
- forged messages: changing or deleting another page's highlight or the page itself, adding a highlight on a page that isn't saved, naming another page in the message, and sending the popup's messages, each refused;
- Move to Bin with 24 highlights, more than a request can name, so Marfa takes them with the page, then Undo, then Restore from In the Bin, each painting them again without a reload and leaving a highlight deleted before in the Bin;
- Marfa refusing the highlight while its page saves, from ⌃⇧H and from the popup, and Try Again;
- Disconnect at the end, which revokes the app.

`on-page.ts` checks the highlighter on pages it serves from this computer, reading the bar, Saved, the card and the note marks through their closed shadow root over the DevTools protocol, and what is painted through `CSS.highlights`, which the page shares. It checks:

- the worker registering the highlighter for the top frame of web pages with access to all sites, and the highlighter running as a page loads;
- no paint rules on a page with nothing painted, and paint rules and highlight names that name only colors;
- the bar on a selection made with the pointer or the keys on a saved page, with six colors and Add Note, and none for a selection the page's script made, for words in a field or in text being edited; a color, which paints the highlight, shows Saved and reaches Marfa; and Add Note, which saves in the default color and opens the card with the note focused;
- the card on a click: its color, a color change applied at once, a note saved after a pause and on close, the note mark at the highlight's end and its click, Escape and a click elsewhere, and Delete;
- a selection over a highlight, which makes a second one, with a click where they overlap opening the newest;
- a reload, and running the highlighter again, which paints nothing twice;
- a version conflict and an unreachable Marfa while the card saves, with Try Again;
- two tabs on one page, where a highlight made in one is painted in the other, and one deleted in one leaves the other and closes its open card;
- the system dark on a light page and the page dark with the system light, where the bar and the card follow the system;
- a page whose CSS fights back and shows its own popover in the top layer, a page that renders its text again, a page that adds its text late, and a page that navigates in place, changing first and rendering the new page late;
- a page that navigates in place after the saved page before it went into Chrome's back/forward cache, which Playwright turns off unless told not to;
- a note, a color and Delete made in a card as its page navigates in place, which reach the highlight it left, and a note Marfa can't be reached for after its card closed, which the page says may not have been saved;
- a note still unanswered as a link leaves its page for another saved one: after Back brings the page from the back/forward cache, the page says the note may not have been saved, and the next note, typed just before the same link, reaches Marfa;
- the Highlights settings reaching an open tab without a reload, Add Note opening the card with highlights not shown, and the registration following the switches and access to all sites, turned off and on again;
- an unreachable Marfa when the page loads, with nothing drawn;
- without access to all sites, nothing painted until the toolbar button looks the page up, or ⌃⇧H runs the highlighter, and highlights kept without the bar while the worker's scripts can't run in the tab, which the test makes fail as Chrome does once access has ended;
- Disconnect at the end, which revokes the app.

`flows.ts` runs the owner's flows from end to end, with Chrome reaching the Marfa through a proxy on this computer that can refuse the Marfa's address. With `MARFA_E2E_ADMIN_KEY`, it registers an owner type, Reading, with a URL field, and checks:

- choosing Reading for Page in Settings, which says the extension can't save it yet, and Allow in Marfa, which names the address the Marfa moved to and then is approved on Marfa's own page there, after which the popup saves the page as Reading;
- a highlight from the bar on that page;
- the Marfa's address refused while connected: the popup says so with Try Again, the menu's Save Page says so, the bar says so and paints nothing, and the card says so with Try Again; then, with the address back, each one saves;
- Chrome started again: still signed in, the page's highlights painted, and the toolbar tick back;
- Disconnect at the end, which revokes the app. It deletes the items it made for good.

`frames.ts` draws each frame of the design the extension shows into `MARFA_E2E_SCREENSHOTS`, light and dark, on real web pages: a long Wikipedia article, a page with no picture, a page with no article, an app that navigates in place, and pages the extension can't read (a `chrome://` page, the Chrome Web Store and a PDF). It checks only what a frame needs, and needs the internet and `MARFA_E2E_ADMIN_KEY`, with which it registers Reading and deletes the items it made for good. Put each screenshot beside its frame to compare them.

None runs in CI, because each needs a Marfa to sign in to.

## Run it

Use a throwaway Marfa, never one that holds data you keep. Each test connects, approves and disconnects as its owner, and registers an app called Marfa for Chrome each time it runs. `save.ts`, `popup.ts`, `menu.ts`, `highlight.ts` and `on-page.ts` also leave the items they made in the Bin. A run that stops part-way can leave the app approved; revoke it with `marfa apps revoke`.

1. Install Playwright's Chromium once:

   ```sh
   pnpm exec playwright install --no-shell chromium
   ```

2. Build the extension, and run the test with the Marfa's address and its owner's username and password:

   ```sh
   pnpm build
   MARFA_E2E_URL=https://marfa.example.com MARFA_E2E_USERNAME=owner MARFA_E2E_PASSWORD=… pnpm test:e2e
   ```

   Run `pnpm test:e2e:save`, `pnpm test:e2e:popup`, `pnpm test:e2e:menu`, `pnpm test:e2e:highlight`, `pnpm test:e2e:on-page`, `pnpm test:e2e:flows` and `pnpm test:e2e:frames` the same way for the saving, popup, menu, highlight, on-page and flows tests and the frames.

The Marfa must be reachable over `https` from this computer, and its owner must sign in with a password.

- `MARFA_E2E_ADMIN_KEY=<key>`, a key with `grants.manage`, also checks that Marfa lists the client's approval once after Sign In Again is closed and signed in again, so other apps and other runs on the same Marfa don't matter. In `popup.ts`, a key that can also purge items checks a page deleted elsewhere. `flows.ts` and `frames.ts` need a key that can also register types and purge items.
- `MARFA_E2E_SCREENSHOTS=<folder>` saves screenshots of the Connect, Connected, Sign In Again and Settings pages there, from `popup.ts` the popup's states, light and dark, from `menu.ts` the pill, from `highlight.ts` the popup with its highlights, and from `on-page.ts` the bar, Saved and the card on a light and a dark page, each named after the design's frames.
- `MARFA_E2E_HEADED=1` shows the browser.

## What it can't check

Chrome's own prompt for host access can't be answered from a test. The copy of the extension under test is granted the Marfa's address and `http://127.0.0.1` at install instead, so `chrome.permissions.request` resolves at once, as it does after the owner chooses Allow. Refused access is checked by making the page's `chrome.permissions.request` answer `false`. The request for access to all sites is checked only as far as Settings showing it once Chrome has granted it. The checks of what access is left use a copy granted the Marfa's address and all sites at install and then started again with them optional, so both stay active. Chrome counts that grant as never made at run time, so it would prompt when Settings asks for the Marfa's address again after access to all sites turns off; the test answers that request itself, and checks only that Settings makes it. Chrome grants an address the extension removed itself without a prompt, but only when it granted that address at run time. For the same reason, an `http` address that redirects is checked only as far as the Connect page asking for the `https` address; the unit tests cover the rest.

A test can't open Chrome's own context menu either, so `menu.ts` clicks an item by dispatching `contextMenus.onClicked` in the worker, after moving the pointer over what the owner would right-click. That click grants no `activeTab`; the `http://127.0.0.1` access granted at install stands in for it. `highlight.ts` presses ⌃⇧H the same way, by dispatching `commands.onCommand`, and gives the tab on a page Chrome keeps from extensions the address a real press would show. All sites are allowed by starting Chrome again with `<all_urls>` in the copy's manifest. `on-page.ts` starts with a copy granted all sites and then started again with them optional, as above, so it can turn access to all sites off and on.

Playwright's headless Chromium emulates a device scale factor of 2, under which Chrome's `highlightsFromPoint` finds nothing, so `on-page.ts` checks clicks on a highlight through the painter's other way of finding them, the caret position.
