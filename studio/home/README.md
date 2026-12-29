# LORE Home

Use Node.js 22.18 or later and install the pinned dependencies with `npm ci`. Once installed, Home builds and runs offline.

## Desktop folders

Run `npm start` to open Home or `npm start -- --project /path/to/project` to open a graph directly. The start and package commands build the same local Home assets.

- **Blank project** and the four starters ask for a name and an empty folder. A blank project starts with just `project.md`. **Open folder** opens an existing project in place.
- Save with ⌘ S or Ctrl S. **Save to a new folder** writes a separate copy and switches to it. **Open in browser** starts a preview for the current folder. Returning Home or switching folders stops that preview. **Connect MCP** provides configuration for the saved files in the active folder.
- Use the arrow beside the editor logo or **Project → Home** to return. Cancel the discard prompt to keep editing. The desktop profile stores recent folder paths, names, stars and timestamps in `recent-projects.json`. Home receives project summaries and opaque IDs. On upgrade the previous last folder appears in the list. If a folder has moved, choose **Open folder** to select its new location.

## Browser drafts

Run `npm run home` for a standalone browser library. To print the URL without opening a tab, run `npm run home -- --no-open`.

The library uses [localhost on port 4242](http://localhost:4242/home/). The server binds IPv4 loopback and serves only the launcher and its static assets. An occupied port causes startup to fail. To deliberately select another origin, build with `npm run home:build` and run `node bin/lore.cjs home --port 4243 --no-open`.

- Choose **Blank project** or one of the four starters, enter a name and select **Create project**. Each creation has its own ID, even if names match. Use the arrow beside the editor logo to return Home. Search with ⌘ K or Ctrl K.
- **Open folder** imports a copy of the selected v1 Markdown project. The browser stores no folder grant. To export your edits, open the project menu and choose **Save to folder** in a supported browser or **Download ZIP**. Choose an empty folder for a new export. The folder connection ends when you leave the editor.
- The browser keeps summaries and Markdown bundles in separate stores in the IndexedDB database `lore.projects`. Stars are stored with summaries. The list or grid preference uses `localStorage`. The legacy direct-file draft keeps its own storage key. Different browsers, profiles and ports have separate libraries. Clearing site data or ending a private session can delete drafts. Export backups for important work.
- Applying edits saves the draft automatically. Pending and failed saves trigger a warning before leaving the page. If storage fails, keep the editor open and retry Home after freeing storage or download the latest ZIP. If another tab has already saved the project, download a ZIP and import its extracted folder as an independent copy.
- The direct-file editor at `prototype/index.html` and authenticated `lore preview <project>` work without a Home build. The preview stays on its own origin at 127.0.0.1 and only serves the specified project.

## Editing an entity

Open **Attributes and tags** in the inspector or Wiki, or choose **Edit** from a node menu. **Create entity**, **Add child** and **Add relation** use the same side panel. Search a picker by typing, move with the arrow keys and press Enter to choose. Escape closes the picker first and returns focus to its field. A second Escape cancels the edit.

Press Enter or comma to add a tag. Leaving the tag field also applies it. The numbered controls set a relation’s weight from 1 to 5. Use **Save** or **Create** to apply changes to the current draft. In a desktop folder or a single-project preview, save the project separately to write those changes to disk.

## Booking API

Create an **Architecture** project or visit **UI kit → Booking API** for a temporary copy. Previously saved projects keep their existing data. Select **Booking API** to browse its four methods. Open **Create booking** to inspect the required header, request fields and JSON, then choose **409** to see the seat conflict. Follow the links to **Capacity service** or **Seat ledger**. The examples are local documentation. Selecting an operation sends no HTTP request.

Each method is an editable entity in **API methods** with a service as its parent. The list and detail views read the same six category fields. Use **Edit** in the inspector or **Attributes and tags** in Wiki. Parameters are an array of objects containing name, in, type, description and required. Responses map status codes to a title, optional headers and optional JSON body. Omit the body for 204. Unrecognized JSON is displayed as source. In an unbuilt direct-file preview, method attributes remain available as plain text.

## Database columns

Select **…** at the end of a row to see column actions. Set **Reference** to **None** to remove the foreign key alone. **Delete column** previews the affected links and requires confirmation. **Undo** restores the last column edit, including removed links. An authored Wiki mention, child entity or other required reference must be resolved before deletion.

## Integration and checks

`npm run home:build` type-checks the source and bundles production assets under the ignored `prototype/build/` directory. Hosts can load `home.css` and `home.js` via local script and link tags, including on file URLs. Call `LoreHome.mount(element, adapter)` to render the library. It returns an unmount callback. The `HomeAdapter` contract in [library.ts](./library.ts) supplies metadata, starters, location and actions. A host opens the editor on successful creation, folder selection or project selection. Rejected promises show errors in Home. The browser-specific v1 bridge lives in [main.tsx](./main.tsx).

The [shared controls](../kit/Controls.tsx) and [entity drawer](../editor/EntityDrawer.tsx) are included in the Home bundle for both browser and Electron. The build also produces an editor-only `editor.js` and `editor.css` for authenticated previews. A preview started without these assets uses the direct-file form. The preview never serves the library bundle.

Run `npm run test:editor` to exercise the live drawer in browser drafts and a disposable single-folder preview. Set `LORE_EDITOR_SHOTS=.cache/editor` to capture the editor and its open category picker at 390, 1024 and 1440 px.

Run `npm run test:desktop` for Electron with temporary folders, a disposable profile and native dialogs stubbed inside the test process. Run `npm run test:home` with Chrome installed or set `CHROMIUM_PATH` to a local Chromium executable. The browser tests use temporary loopback ports and isolated contexts. Run `npm test` for the full Node suite.
