# Chrome Web Store listing

Everything the Chrome Web Store Developer Dashboard asks for, ready to paste. Nothing here has been submitted, and no date for submitting it is set.

The fields follow Chrome's documentation for the [Store listing tab](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) and the [Privacy practices tab](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy). Check each against the live dashboard when you submit, since its forms can change.

## Before you submit

- Give the manifest a release version. `package.json` holds `0.0.0`, which WXT writes into the manifest.
- Decide the extension ID. The store assigns its own ID, and the manifest's `key` fixes a different one for installs from source. Upload the package without publishing, then either remove `key` from the uploaded build or replace it with the public key the dashboard shows under **Package**, so installs from source and from the store share one ID.
- Publish the privacy policy at a stable address. This listing points to the README's Privacy section.
- Add the Limited Use statement to the privacy policy: "The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements." Chrome's [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) says Limited Use doesn't cover data sent to a server the user chooses, but the statement costs nothing.
- Read the [User Data Policy's disclosure requirements](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements) again. Access to all sites is off until the owner allows it on the Connect page or in Settings, and that page says what it's for; confirm that this is the prominent disclosure the policy asks for.

## Store listing tab

**Name** (from the manifest):

```text
Marfa for Chrome
```

**Summary** (the manifest's `description`, 132 characters at most; this one is 74):

```text
Save pages, links and images to your own Marfa, and highlight on any page.
```

**Description:**

```text
Marfa for Chrome saves what you find on the web into your own Marfa, the data layer you run yourself. Nothing goes anywhere else.

Save the page you're on
Click the Marfa icon or press Shift+Command+S (Ctrl+Shift+S on Windows). Add a note, a collection and tags, choose your library or your feed, and save. Turn on Article text to keep the article's words with the page. Once it's saved, every change you make in the popup is saved as you go.

Save from the context menu
Right-click to save the page, a link or an image, or to highlight the text you selected.

Highlight as you read
Select text on a saved page and pick one of six colors, or add a note. Click a highlight to change it or delete it. Your highlights come back when you return to the page, and each one is its own item in your Marfa, linked to the page.

Save the way you want
Choose the Marfa type for pages, articles, highlights, images and links, whether each goes to your library or your feed, its collection and tags, and where each field's value comes from.

Private by design
The extension sends what you save only to your Marfa. It collects no analytics or telemetry and sends nothing to WithMarfa. It reads a page only when you act on it, unless you allow access to all sites so your highlights show on every page.

You need a Marfa of your own to use this extension. Learn more at https://docs.marfa.so.
```

**Category:** Workflow & Planning.

**Language:** English.

**Store icon:** `public/icon/128.png`.

**Screenshots** (1280×800, PNG), in this order:

1. `screenshots/1-save-a-page.png`: the popup saving a page, with a note and tags.
2. `screenshots/2-saved-page-with-highlights.png`: a saved page with three highlights, and the popup's list of them.
3. `screenshots/3-highlight-bar.png`: the highlight bar over a selection.
4. `screenshots/4-highlight-card.png`: a highlight's card, with its colors and note.
5. `screenshots/5-settings.png`: Settings.

They were taken in Chromium against a throwaway Marfa, on an article written for them, at `field-notes.example`. The Marfa's address in Settings reads `marfa.example.com`.

**Homepage URL:** `https://github.com/withmarfa/marfa-chrome-extension`

**Support URL:** `https://github.com/withmarfa/marfa-chrome-extension/issues`

## Privacy practices tab

**Single purpose:**

```text
Marfa for Chrome saves web pages, links, images and highlights into the user's own Marfa server, and shows those highlights on the pages they belong to.
```

**Permission justifications:**

| Permission                               | Justification                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                                | Keeps the user's settings (in Chrome's synced storage), their sign-in to their Marfa (in local storage), and the popup's unsaved form for each tab (in session storage). Content scripts can reach none of them.                                                                                                                                              |
| `identity`                               | Runs the sign-in to the user's Marfa with `chrome.identity.launchWebAuthFlow`, so the user can allow the extension on their Marfa's own approval page (OAuth with PKCE).                                                                                                                                                                                      |
| `activeTab`                              | Reads the page the user acts on (by clicking the toolbar button, choosing a context menu item or pressing a shortcut), to save it or to highlight on it.                                                                                                                                                                                                      |
| `scripting`                              | Injects the extension's own scripts into the active tab to read the page's title, address, selection and article text, and to draw highlights. With optional access to all sites, it registers the script that shows the user's highlights on pages they saved.                                                                                               |
| `contextMenus`                           | Adds Save Page, Save Link, Save Image and Highlight to the context menu.                                                                                                                                                                                                                                                                                      |
| Host permission (optional, `<all_urls>`) | Requested at run time only. When the user connects, or signs in again after their Marfa moved, the extension asks for their Marfa's address alone, to send what they save there. Access to all sites is asked for only if the user chooses it, to show their highlights and the highlight bar on every page and to mark pages they saved on the toolbar icon. |

**Remote code:** No, I am not using remote code. Every script is in the package.

**Data usage**, what the extension handles. The extension sends this data only to the Marfa server the user connects it to, which the user runs or chooses. Check every category that applies on the live form; as of this writing they are:

- **Authentication information:** yes. The extension holds the OAuth tokens for the user's Marfa, on this computer only.
- **Web history:** yes. With access to all sites, it sends the address of each page the user opens to their own Marfa, to find out whether the page is saved. It also saves the addresses of pages the user saves.
- **Website content:** yes. It saves the text, selection, images and page details the user chooses to save.
- **Personally identifiable information:** yes, conservatively. It reads the user's Marfa username to show which account is connected.
- **Health, financial and payment information, personal communications, location, and user activity:** no.

**Certifications:** check all three.

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** `https://github.com/withmarfa/marfa-chrome-extension#privacy`
