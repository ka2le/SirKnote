# Sir Knote

The notes-only website version of the Sir Knote Android app. No AI integration. The mobile interface uses the original night-green palette, Instrument Sans and IBM Plex Mono fonts, custom stationery icons, two-column overview, and ruled note editor. Desktop preserves the overview-to-editor navigation, with a wider overview grid and readable editor width.

## Use

Create text notes and checklists with the two mint keys. Changes save automatically to IndexedDB on the current browser and device. Pin notes, assign multiple tags, choose colors, attach photos, search, and filter by multiple tags. Lists support sections, section colors, checked items, bulk actions, drag handles and keyboard reordering. Storage lists include item search and numeric box sorting. Shopping lists work as checklists without AI sorting.

The website starts with an empty notebook. The tag catalog follows the Android app. Tags and colors are manual. Notes are not uploaded to a server. Export and import JSON backups from Settings or the overview menu to transfer notes. Import adds separate copies and never overwrites local content. Photos are resized to at most 2000 pixels and stored in the backup. Clearing browser/site data removes local notes; export first.

The service worker caches the app after a successful online visit, so it can reopen offline. Browsers that support installation can add it to the home screen. One writable tab per browser profile prevents accidental concurrent overwrites.

## Fullscreen

Open Notes options or Note options (the existing dots menu), then choose Fullscreen. The same item becomes Exit fullscreen while active; Escape/browser exit updates its state. Keyboard users can focus the options menu, press Enter, then Tab to the named action. Unsupported browsers show an explanation in that menu. Resizing and fullscreen retain the draft without rebuilding the editor. New notes and lists inherit the active tag filters.

## Android matching and reusable references

The active Android app in `E:/Codex/AIChat` is the visual and interaction authority. Search, filter/sort menus, visible-note selection and tagging, contextual note actions, title editing, metadata sheets, storage box cards, section/list editing and Undo follow its working patterns within the notes-only web scope. Touch holds, right click or Shift+F10 open a note's context menu. Move earlier/later provides accessible manual ordering.

See [parity evidence](PARITY.md) and the durable local [reference index](<E:/Codex/App UI Reference/sir-knote/README.md>) for native originals, web comparisons, provenance and reproduction steps. Future portfolio work should use that index; these changes do not publish or edit a portfolio.


## Google Keep

**Automatic phone, Codex and Google Keep sync are deferred.** Backup export/import is a manual transfer, not automatic sync. There are no credential inputs, Google requests, companion processes, or hosted sync endpoints in this version. The original Android master-token flow requires an auth endpoint that does not allow browser cross-origin access. Google Keep's notes endpoint supports CORS, but a static website cannot exchange/renew a master token directly. A later implementation needs an approved architecture for renewal. The Keep row in Settings explicitly shows its deferred status.

## Develop

Requires Node.js 22 or newer. No package installation or third-party JavaScript runtime dependencies.

```sh
npm run dev
npm run check
```

Preview at http://127.0.0.1:4173/. `npm run build` copies `web/` to `dist/`. All asset URLs are relative so the app runs at the GitHub Pages project path `/SirKnote/` as well as a domain root.

## Publish

This directory is an independent Git repository. Push `main` to `ka2le/SirKnote`; `.github/workflows/pages.yml` checks, builds, and publishes `dist/` to GitHub Pages. Set the repository's Pages source to GitHub Actions. Only this directory belongs in that repository; Android sources, signing files, local credentials, and device data stay outside it.

## Shortcuts

| Shortcut                         | Action                             |
| -------------------------------- | ---------------------------------- |
| Alt N / Alt L                    | New note / list                    |
| Ctrl/Command K                   | Search notes                       |
| Ctrl/Command Z outside an editor | Undo application change            |
| Enter in a list row              | Add row below                      |
| Shift Enter                      | Newline in current row             |
| Alt Up / Down in a row           | Move row                           |
| Escape                           | Close dialog or return to overview |

Text fields retain native browser undo. The toolbar Undo also restores structural changes and grouped typing. Touch users can drag the dedicated handles or tap one for Move up / Move down.

## Credits

Design, custom icons, and application behavior are adapted from the local Sir Knote Android project. Font licenses are included in `web/assets/` and linked from Settings.
