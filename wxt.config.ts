import { defineConfig } from 'wxt';
import { chromeUtf8 } from './build/chrome-utf8';
import { DEFUDDLE_DIST, defuddleWithoutHosts } from './build/defuddle-without-hosts';

export default defineConfig({
  imports: false,
  alias: { '@defuddle': DEFUDDLE_DIST },
  vite: () => ({
    plugins: [defuddleWithoutHosts(), chromeUtf8()],
    // Vite drops `/*!` notices when it minifies; the BSD license of code adapted from Hypothesis needs its notice kept.
    build: { rolldownOptions: { output: { comments: { legal: true } } } },
  }),
  manifestVersion: 3,
  manifest: {
    name: 'Marfa for Chrome',
    description: 'Save pages, links and images to your own Marfa, and highlight on any page.',
    // Chrome 140 is the first to accept `storage.local.setAccessLevel`, which keeps the tokens from content scripts.
    minimum_chrome_version: '140',
    permissions: ['storage', 'identity', 'activeTab', 'scripting', 'contextMenus'],
    optional_host_permissions: ['<all_urls>'],
    options_ui: { page: 'settings.html', open_in_tab: true },
    commands: {
      _execute_action: {
        suggested_key: { default: 'Ctrl+Shift+S', mac: 'Command+Shift+S' },
      },
      'highlight-selection': {
        suggested_key: { default: 'Ctrl+Shift+H', mac: 'MacCtrl+Shift+H' },
        description: 'Highlight Selection',
      },
    },
    // Fixes the extension ID for every install from source (README, "The extension ID").
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAnMJbPXNfHoLNmcB3nWLZhrMc9TwdJet9VefUFQZSK7Tga4NVeYa1jRXV9YZtGjbLjSGCsYXm8ZsnIFahD9r1h3dP2hvpDVn95cNETeYv4quJhd/50FRgXEeqyhfWndB+I1wyM2a0VijBVJ8biiUXb0TUybn3maZme1hqxIVxPdL4JL4p6iVU+Re5rpilQ0tI9njdU7sChabUNbVaubP3arsGsc5ySRwQ2dENryzgk3tGUJa0v7mFRCl5JjTBXQVsftLFAdPG4QXqZ7dG/d2jA3hibqzYsd/dIaHpwjjl8fXb3ZbOJEN2AnOyowbHBV+xevGQD4pIRN5jcRQ1yD+PbwIDAQAB',
  },
});
