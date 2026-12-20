# End-to-end test

`connect.ts` loads the built extension in Playwright's Chromium, headless, and connects it to a real Marfa. It checks:

- the problems the Connect page names: an empty or unreadable address, a server that isn't a Marfa, an address that doesn't answer, refused access, and a closed approval window;
- an `http` address that redirects, which asks for the `https` address instead;
- connecting and approving on Marfa's own page, then staying signed in after Chrome restarts;
- that a content script can't read the tokens in `chrome.storage.local`;
- one refresh shared by three pages that need a token at the same moment;
- a 429 and an HTML 403 from the token endpoint, which keep the sign-in, and Marfa's own `invalid_grant`, after a reused refresh token and after the approval is revoked, which lapses it;
- Sign In Again, closing its window, and signing in again with the same client;
- asking Marfa for one more type, Disconnect, and Change Address.

It doesn't run in CI, because it needs a Marfa to sign in to.

## Run it

Use a throwaway Marfa, never one that holds data you keep. The test connects, approves and disconnects as its owner, and registers an app called Marfa for Chrome each time it runs. A run that stops part-way can leave the app approved; revoke it with `marfa apps revoke`.

1. Install Playwright's Chromium once:

   ```sh
   pnpm exec playwright install --no-shell chromium
   ```

2. Build the extension, and run the test with the Marfa's address and its owner's username and password:

   ```sh
   pnpm build
   MARFA_E2E_URL=https://marfa.example.com MARFA_E2E_USERNAME=owner MARFA_E2E_PASSWORD=… pnpm test:e2e
   ```

The Marfa must be reachable over `https` from this computer, and its owner must sign in with a password.

- `MARFA_E2E_ADMIN_KEY=<key>`, a key with `grants.manage`, also checks that Marfa lists one Marfa for Chrome after Sign In Again is closed and signed in again. Start with no Marfa for Chrome approved (`marfa apps list`).
- `MARFA_E2E_SCREENSHOTS=<folder>` saves screenshots of the Connect, Connected, Sign In Again and Settings pages there.
- `MARFA_E2E_HEADED=1` shows the browser.

## What it can't check

Chrome's own prompt for host access can't be answered from a test. The copy of the extension under test is granted the Marfa's address and `http://127.0.0.1` at install instead, so `chrome.permissions.request` resolves at once, as it does after the owner chooses Allow. Refused access is checked by making the page's `chrome.permissions.request` answer `false`. The request for access to all sites is checked only as far as Settings showing it once Chrome has granted it. For the same reason, an `http` address that redirects is checked only as far as the Connect page asking for the `https` address; the unit tests cover the rest.
