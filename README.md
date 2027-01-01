# Sir Knote

The notes-only website version of the Sir Knote Android app. No AI integration. The mobile interface uses the current charcoal and sage palette, Instrument Sans and IBM Plex Mono fonts, custom stationery icons, two-column overview, and ruled note editor. Desktop preserves the overview-to-editor navigation, with a wider overview grid and readable editor width.

## Use

Create text notes and checklists with the two notebook keys. Changes save automatically to IndexedDB on the current browser and device. Pin notes, assign multiple tags, choose colors, attach photos, search, and filter by multiple tags. Lists support sections, section colors, checked items, bulk actions, drag handles and keyboard reordering. Storage lists include item search and numeric box sorting. Shopping lists can sort by store order using local word matches.

The website starts with an empty notebook. The tag catalog follows the Android app. Tags and colors are manual. Notes are not uploaded to a server. Export and import JSON backups from Settings or the overview menu to transfer notes. Import adds separate copies and never overwrites local content. Photos are resized to at most 2000 pixels and stored in the backup. Clearing browser/site data removes local notes; export first.

The service worker caches the app after a successful online visit, so it can reopen offline. Browsers that support installation can add it to the home screen. One writable tab per browser profile prevents accidental concurrent overwrites.

## Notebook update, January 2027

Search shows the matching line or list item with its current checkmark. Open it to see the match, then return to the same results. Closing the editor ends the current typing group. Reopen the note in this session to continue using its Undo and Redo history. The overview keeps its own controls for pinning and ordering.

- Use the chevron on a section to fold it. Checked rows remain accessible. Duplicate checked entries show their sections. Select a heading to edit the name, choose its color, insert a row or delete the heading. Notes, sections and tags have 20 color choices.
- Storage lists switch between cards and expandable sections in Note options. Edit or check individual contents, use Enter to split and Alt + Up or Down to move a line inside a box. A switch back to cards keeps the same boxes, including repeated numbers.
- Choose Meals or Pantry as the type of a list. Paste several lines into a new empty item to enter them together. For shopping, create a Store order list of departments or items. Choose the route on the shopping list and tap Sort. The built-in ICA Maxi route is available without setup. Categories use English and Swedish word matches and may miss unfamiliar products.
- In Note options, Floating note or Floating checklist opens another view of the same editor. Browsers with Document Picture-in-Picture can keep the window above others. Other browsers may open an ordinary popup or another tab. The main tab must stay open.
- Deep Copy exports the current structured list as JSON, including row metadata. Deep Paste previews a JSON file or text and merges rows into the open list when you apply the changes. A blank untitled checklist can adopt a different list type. Deep transfer covers general, shopping, storage, store order, Meals and Pantry lists. Files stay in the browser. Enable saved versions explicitly to include structured history captured since this update, including deleted text. Deep Paste merges only the current list. Use a notebook backup for attachments. Check exported text before sharing.

The browser edition remains a local notebook. It has no chat or model runtime, cross-app Food, Readwing or Buds connections, Android overlay service, or account sync. Deep Paste is an explicit transfer and keeps unrelated rows. Browser backups preserve the current notebook separately from Android.

## Fullscreen

Open Notes options or Note options (the existing dots menu), then choose Fullscreen. The same item becomes Exit fullscreen while active; Escape/browser exit updates its state. Keyboard users can focus the options menu, press Enter, then Tab to the named action. Unsupported browsers show an explanation in that menu. Resizing and fullscreen retain the draft without rebuilding the editor. New notes and lists inherit the active tag filters.

## Android matching and reusable references

The active Android app in `E:/Codex/AIChat` is the visual and interaction authority. Search, filter/sort menus, visible-note selection and tagging, contextual note actions, title editing, metadata sheets, storage box cards, section/list editing and Undo follow its working patterns within the notes-only web scope. Touch holds, right click or Shift+F10 open a note's context menu. Move earlier/later provides accessible manual ordering.

See [parity evidence](PARITY.md) and the durable local [reference index](<E:/Codex/App UI Reference/sir-knote/README.md>) for native originals, web comparisons, provenance and reproduction steps. Future portfolio work should use that index; these changes do not publish or edit a portfolio.


## Google Keep

**Automatic phone, Codex and Google Keep sync are deferred.** Backup export/import is a manual transfer, not automatic sync. There are no credential inputs, Google requests, companion processes, or hosted sync endpoints in this version. The original Android master-token flow requires an auth endpoint that does not allow browser cross-origin access. Google Keep's notes endpoint supports CORS, but a static website cannot exchange/renew a master token directly. A later implementation needs an approved architecture for renewal. Settings lists the supported local backup commands.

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

## Local files and timestamped lists — 8 December 2026

Attach files uses the browser chooser for images, audio and documents. Images retain the existing resized-photo workflow. Other files retain their original bytes and filenames in IndexedDB and JSON backups. Audio plays beside its note or list item; the local options offer Download and recoverable Remove. In lists, new files attach beneath the last focused row, or create an ordinary row when no row is focused. Splitting keeps files with the original row; merging moves them with that row’s content. Row deletion removes its attachments in the same Undo operation. This is row-level browser placement, not Android’s exact text-cursor embedding, camera app or cross-app sharing. Files never upload to a service.

Limits: eight files per selection, 20 MB per file, and a 90 MB notebook budget while attaching files (JSON imports allow 100 MB). Browser quota can be lower; a refused transaction leaves the previous stored notebook intact, keeps edits in memory and offers Export and Retry next to the notebook. Export pending edits before closing a failed save. Download creates a short-lived URL from the stored bytes; audio uses the stored data after reopening. No object URL is saved.

Choose Time stamped from a list’s existing metadata editor. Dates and 24-hour times edit directly, retain incomplete drafts with format feedback, and survive type changes and backup transfer. Enter moves date → time → item; another Enter creates a fresh timestamped row. The top sort orders oldest first inside existing sections and checked groups; equal values retain order and incomplete values sort last. Optional Pick controls use the browser’s native date/time picker where supported.

## Notebook update, 12 December 2026

Settings → App language switches between English and Svenska. The choice stays in this browser. Note text, tag names, files and backup content keep their original language. Open Tags from Settings or Notes options to search titles, shorthand and descriptions. Edit any field directly. A blank or duplicate name stays as a draft while the previous valid name continues to work.

Filter by list type, configured tags and loose tags. A new list inherits a single selected list type and the active ordinary tags. In Note options, Convert to list splits on newlines and Convert to note keeps the text in stored order. Conversion clears checklist state, sections, dates and list type. Use Undo in the editor to reverse it. Files follow their source line where possible. Sections jumps to a section within a list.

Note options → History shows saved editing sessions. Expand a date, compare with an earlier one, or show the full text. History is local to this browser and retains up to 50 sessions per note, including text since removed, metadata and attachment names. It does not duplicate file or photo bytes. Backups include the current notebook only and never include earlier versions.
