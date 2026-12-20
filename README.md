# Marfa for Chrome

Save pages, links and images to your own Marfa from Chrome, and highlight on any page.

Marfa for Chrome is early work. Saving and highlighting aren't built yet.

## Install

This extension isn't in the Chrome Web Store yet. Marfa changes often, and the extension changes with it. Once Marfa reaches version 0.1, the extension will be submitted to the store. Until then, install it from source.

You need Chrome 120 or later, [Node.js](https://nodejs.org) 22.18 or later, [pnpm](https://pnpm.io), and Git.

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

## What is Marfa?

Marfa is **a data layer that you run yourself**.

- **One place for your data.** Your notes, tasks, bookmarks, files, and anything else you choose to store live in one server that you own.
- **Typed items.** Each item has a type, such as a note or a bookmark, and the type says what the item holds.
- **Shared by your apps.** The apps you allow read and write the same items, so **your data stays put when you change apps**.
- **Yours.** The server runs on your own computer, or on one you choose, and your data stays there.

Marfa is early software. Expect breaking changes until version 1.0. To learn more, see the [Marfa docs](https://docs.marfa.so).

## Privacy

The extension talks only to your Marfa. It sends nothing to anyone else: no analytics, no telemetry, and no AI service. Its settings are kept in Chrome, never in Marfa.

## License

MIT. See [LICENSE](LICENSE). To work on the extension, see [AGENTS.md](AGENTS.md).
