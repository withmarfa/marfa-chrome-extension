# Marfa for Chrome

Save pages, links and images to your own Marfa from Chrome, and highlight on any page.

Marfa for Chrome is early work.

## Install

This extension isn't in the Chrome Web Store yet. Marfa changes often, and the extension changes with it. Once Marfa reaches version 0.1, the extension will be submitted to the store. Until then, install it from source.

You need Chrome 140 or later, [Node.js](https://nodejs.org) 22.18 or later, [pnpm](https://pnpm.io), and Git.

1. Clone the repository, and open it:

   ```sh
   git clone https://github.com/withmarfa/marfa-chrome-extension.git
   cd marfa-chrome-extension
   ```

2. Install the dependencies, and build the extension:

   ```sh
   pnpm install
   pnpm build
   ```

3. In Chrome, open `chrome://extensions`.
4. Turn on **Developer mode**.
5. Click **Load unpacked**, and choose the `.output/chrome-mv3` folder inside the repository.

To update, run `git pull`, `pnpm install` and `pnpm build`, then click the reload button on the extension's card in `chrome://extensions`.

### The extension ID

Every install from source has the same extension ID, `mkcmhkdbkmdahgcomfagibpelcbfande`, because the manifest carries a public key. Chrome derives the ID from that key instead of from the folder you load.

## Connect to your Marfa

1. Click the Marfa icon in Chrome's toolbar. If you don't see it, click the puzzle piece and pin Marfa for Chrome.
2. Enter your Marfa's address, such as `marfa.example.com`, and click **Continue**.
3. Chrome asks to let the extension reach that address. Choose **Allow**.
4. Your Marfa asks you to sign in, if you aren't already, and to allow Marfa for Chrome. Choose **Allow**.

To highlight on any page, the extension needs access to all sites. Click **Allow** on the page that says you're connected, or turn on **Access to all sites** in Settings, where you can also turn it off. Without it, the extension reaches a page only after you click its icon, choose it in the context menu or press its shortcut.

To disconnect, open Settings (right-click the icon, then **Options**) and click **Disconnect**. Your Marfa stops letting the extension in. If your Marfa doesn't confirm it, Settings says so: remove Marfa for Chrome from your Marfa's apps too.

If your Marfa moves to a new address, open Settings and click **Change Address…**. The extension signs out of the old address and opens the Connect page, where you enter the new one. If the old address doesn't confirm the sign-out, Settings says so: remove Marfa for Chrome from the apps of your Marfa at that address too.

### What the extension asks your Marfa for

Marfa for Chrome asks to save bookmarks, articles, highlights and images, to read your collections, to link items to collections and highlights to their pages, to read your username, and to stay signed in. To save another type, the extension asks your Marfa again, and your Marfa shows you what is added.

## Choose how items are saved

In Settings, under **Items**, click a kind of item (a page, a highlight, an image, or a link) to choose its type, whether it goes to your library or your feed, its collection and tags, and where each field's value comes from: a value read from the page, a fixed value, a template, or nothing. If the extension can't save a type yet, click **Allow in Marfa**. Settings saves each change as you make it.

To change the keyboard shortcuts, click **Change in Chrome** under **Shortcuts**.

## What is Marfa?

Marfa is **a data layer that you run yourself**.

- **One place for your data.** Your notes, tasks, bookmarks, files, and anything else you choose to store live in one server that you own.
- **Typed items.** Each item has a type, such as a note or a bookmark, and the type says what the item holds.
- **Shared by your apps.** The apps you allow read and write the same items, so **your data stays put when you change apps**.
- **Yours.** The server runs on your own computer, or on one you choose, and your data stays there.

Marfa is early software. Expect breaking changes until version 1.0. To learn more, see the [Marfa docs](https://docs.marfa.so).

## Privacy

The extension sends nothing about you anywhere but your Marfa, apart from Chrome sync: its settings (each kind's type, tags, fixed values and templates, and the types it has saved pages as) are kept in Chrome's synced storage, which Chrome copies to your other computers through your Google account when Chrome sync is on. Nothing else leaves: no analytics, no telemetry, and no AI service. The only other requests it makes are for images the page itself names, such as its preview image or an image you save, and never for an address it can tell is on your own computer or network, unless the page is on one. It makes them only when you act, without cookies and without telling the site which page you were on. If a site redirects one of these requests to an address on your computer or network, the extension keeps nothing from it. Without access to your sites, it reads a page only when you act on it, such as by clicking its icon. If you allow it access to all sites, it reads each page you open and asks your Marfa whether you saved it, sending the page's address, including its query, to show a check mark on its icon and your highlights on the page. While a saved page is open, the page itself can see which of its passages you highlighted. If you allow the extension in Incognito, it does nothing in an Incognito window until you click its icon, choose it in the context menu or press its shortcut there. Its sign-in stays on this computer, in Chrome's storage for the extension, and is never synced. Its settings are never kept in Marfa.

## License

MIT. See [LICENSE](LICENSE). To work on the extension, see [AGENTS.md](AGENTS.md).
