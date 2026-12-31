# Marfa for Chrome

Save pages, links and images to your own Marfa from Chrome, and highlight on any page.

Marfa for Chrome is early work. The Marfa docs explain how to [add it to Chrome](https://docs.marfa.so/use/add-marfa-for-chrome) and how to [save from it](https://docs.marfa.so/use/save-from-chrome).

## What it does

- **Save the page you're on.** Click the Marfa icon in the toolbar, or press ⇧⌘S (Ctrl+Shift+S on Windows and Linux). Add a note, a collection and tags, choose your library or your feed, and click **Save**. Turn on **Article text** to save the article's text with the page. If the page is already saved, from another computer for example, **Save** adds your note, tags and choices to it and keeps what it holds. Once the page is saved, the popup saves each change as you make it, lists your highlights, and moves the page to the bin with the trash button.
- **Save from the context menu.** Right-click and choose **Marfa for Chrome**, then **Save Page**, **Save Link**, **Save Image** or **Highlight**.
- **Highlight.** On a saved page, select text and choose a color in the bar that appears, or click the note button to highlight in your default color and add a note. Click a highlight to change its color or note, or to delete it. On a page you haven't saved yet, choose **Highlight** in the context menu, or press ⌃⇧H (Ctrl+Shift+H on Windows and Linux), to save the page and the highlight together. Your highlights appear again when you come back to the page.
- **Choose how each kind is saved.** In Settings, choose the Marfa type, library or feed, collection, tags and field values for pages, articles, highlights, images and links.

Each highlight is a separate item in your Marfa, linked to its page.

## Install

This extension isn't in the Chrome Web Store yet. Marfa changes often, and the extension changes with it. Until it's in the store, install it from source.

You need Chrome 140 or later, [Node.js](https://nodejs.org) 26 or later, [pnpm](https://pnpm.io), and Git.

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

If your Marfa moves to a new address, your sign-in ends. Click **Sign In Again**. The extension names the new address; click **Sign In Again** once more, and choose **Allow** when Chrome asks to let the extension reach it.

If the old address no longer answers, open Settings and click **Change Address…**. The extension signs out of the old address and opens the Connect page, where you enter the new one. If the old address doesn't confirm the sign-out, Settings says so: remove Marfa for Chrome from the apps of your Marfa at that address too.

### What the extension asks your Marfa for

Marfa for Chrome asks to save bookmarks, articles, highlights and images, to read and make collections, to link items to collections and highlights to their pages, to read your username, and to stay signed in. To save another type, the extension asks your Marfa again, and your Marfa shows you what is added.

## Choose how items are saved

In Settings, under **Items**, click a kind of item (a page, a highlight, an image, or a link) to choose its type, whether it goes to your library or your feed, its collection and tags, and where each field's value comes from: a value read from the page, a fixed value, a template, or nothing. If the extension can't save a type yet, click **Allow in Marfa**. Settings saves each change as you make it. Until you change them, links go to your feed, highlights go wherever their page is, and everything else goes to your library.

Under **Highlights**, choose whether highlights show on pages, whether the bar appears when you select text, and the default color.

To change the keyboard shortcuts, click **Change in Chrome** under **Shortcuts**.

## Permissions

The extension holds no access to any site when you install it. It asks Chrome for access to your Marfa's address when you connect, and for access to all sites only if you allow it.

| Permission                           | Why the extension needs it                                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                            | Keeps your settings, your sign-in and the popup's unsaved form.                                                                                 |
| `identity`                           | Opens your Marfa's sign-in page in its own window and receives the answer, so you can allow the extension.                                      |
| `activeTab`                          | Reads the page you act on, when you click the icon, use the context menu or press a shortcut.                                                   |
| `scripting`                          | Runs the extension's own scripts in that page, to read its title, address, selection and article text, and to show your highlights.             |
| `contextMenus`                       | Adds **Marfa for Chrome** to the context menu.                                                                                                  |
| Access to your Marfa's address       | Sends what you save to your Marfa. Asked for when you connect, and again if your Marfa moves.                                                   |
| Access to all sites, if you allow it | Shows your highlights and the highlight bar on every page you open, and a check mark on the icon for a page you saved. Turn it off in Settings. |

## Privacy

Marfa for Chrome sends what you save only to the Marfa you connect it to. It collects no analytics or telemetry, uses no AI service, and sends nothing to WithMarfa or anyone else. Its settings travel with Chrome sync, if you turn sync on.

In detail:

- **Settings:** each kind's type, tags, fixed values and templates, and the types it has saved pages as, are kept in Chrome's synced storage, which Chrome copies to your other computers through your Google account when Chrome sync is on. They're never kept in Marfa, and the pages you visit can't read them.
- **Sign-in:** it stays on this computer, in Chrome's storage for the extension, where the pages you visit can't read it, and is never synced.
- **Images:** the only requests the extension makes to anywhere but your Marfa are for images the page itself names, such as its preview image or an image you save. It makes them only when you act, without cookies and without telling the site which page you were on, and never to an address it can tell is on your own computer or network, unless the page is on one. If a site redirects one of these requests to an address on your computer or network, the extension keeps nothing from it.
- **Reading pages:** without access to your sites, it reads a page only when you act on it, such as by clicking its icon. If you allow it access to all sites, it reads each page you open and asks your Marfa whether you saved it, sending the page's address, including its query, to show a check mark on its icon and your highlights on the page.
- **Highlights:** while a saved page is open, the page itself can see which of its passages you highlighted.
- **Incognito:** if you allow the extension in Incognito, it does nothing in an Incognito window until you click its icon, choose it in the context menu or press its shortcut there.

## What is Marfa?

Marfa is **a data layer that you run yourself**.

- **One place for your data.** Your notes, tasks, bookmarks, files, and anything else you choose to store live in one server that you own.
- **Typed items.** Each item has a type, such as a note or a bookmark, and the type says what the item holds.
- **Shared by your apps.** The apps you allow read and write the same items, so **your data stays put when you change apps**.
- **Yours.** The server runs on your own computer, or on one you choose, and your data stays there.

Marfa is early software. Expect breaking changes until version 1.0. To learn more, see the [Marfa docs](https://docs.marfa.so).

## Development

```sh
pnpm dev            # a development build that reloads, in .output/chrome-mv3-dev
pnpm test           # unit tests
pnpm lint           # ESLint
pnpm typecheck      # TypeScript
pnpm format:check   # Prettier
```

The end-to-end tests run against a Marfa you can throw away; see [e2e/README.md](e2e/README.md). The Chrome Web Store listing and its screenshots are in [store/](store/listing.md). To work on the extension, see [AGENTS.md](AGENTS.md).

## License

MIT. See [LICENSE](LICENSE).
