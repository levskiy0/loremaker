# LORE Home

Use Node.js 22.18 or later. Install the pinned dependencies with `npm ci`, then run `npm run home`. With the dependencies installed, the build and launcher work offline. To print the URL without opening a tab, run `npm run home -- --no-open`.

The library uses [localhost on port 4242](http://localhost:4242/home/). The server binds IPv4 loopback and serves only the launcher and its static assets. An occupied port causes startup to fail. To deliberately select another origin, build with `npm run home:build` and run `node bin/lore.cjs home --port 4243 --no-open`.

## Projects and recovery

- Choose **Blank project** or one of the four starters, enter a name and select **Create project**. Each creation has its own ID, even if names match. Use the arrow beside the editor logo to return Home. Search with ⌘ K or Ctrl K.
- **Open folder** imports a copy of the selected v1 Markdown project. The browser stores no folder grant. To export your edits, open the project menu and choose **Save to folder** in a supported browser or **Download ZIP**. Choose an empty folder for a new export. The folder connection ends when you leave the editor.
- The browser keeps summaries and Markdown bundles in separate stores in the IndexedDB database `lore.projects`. Stars are stored with summaries. The list or grid preference uses `localStorage`. The legacy direct-file draft keeps its own storage key. Different browsers, profiles and ports have separate libraries. Clearing site data or ending a private session can delete drafts. Export backups for important work.
- Applying edits saves the draft automatically. Pending and failed saves trigger a warning before leaving the page. If storage fails, keep the editor open and retry Home after freeing storage or download the latest ZIP. If another tab has already saved the project, download a ZIP and import its extracted folder as an independent copy.
- The direct-file editor at `prototype/index.html` and authenticated `lore preview <project>` work without a Home build. The preview stays on its own origin at 127.0.0.1 and only serves the specified project.

## Integration and checks

`npm run home:build` type-checks the source and bundles production assets under the ignored `prototype/build/` directory. Hosts can load `home.css` and `home.js` via local script and link tags, including on file URLs. Call `LoreHome.mount(element, adapter)` to render the library. It returns an unmount callback. The `HomeAdapter` contract in [library.ts](./library.ts) supplies metadata, starters, location and actions. A host opens the editor on successful creation, folder selection or project selection. Rejected promises show errors in Home. The browser-specific v1 bridge lives in [main.tsx](./main.tsx).

Run `npm run test:home` with Chrome installed or set `CHROMIUM_PATH` to a local Chromium executable. The tests use temporary loopback ports and isolated browser contexts. Run `npm test` for the full Node suite.
