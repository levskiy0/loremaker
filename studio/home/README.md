# LORE Home

Use Node.js 22.18 or later and install the pinned dependencies with `npm ci`. Once installed, Home builds and runs offline.

## Project covers

In Home, use the camera beside a project's star in either grid or list view. Choose **Upload image** or drop a PNG, JPEG or WebP file up to 10 MB and 40 megapixels. Drag the image or focus the preview and use the arrow keys to adjust the crop. **Save cover** applies it to that project. **Cancel** or Escape leaves the last saved cover in place. Choose **Use default** and save to restore the starter drawing or file icon.

Home stores a 768 × 384 WebP in the local library per project ID. The original stays on your device. The image is separate from the project files, ZIP exports and node artwork. Clearing only the cover store restores the defaults and leaves project content intact. Clearing all browser site data also deletes browser drafts. Export a backup first. Browser profiles and the desktop app have separate libraries. If two tabs replace a cover, the last completed save wins. Refocusing Home refreshes the thumbnails.

## Node appearance

Select a node and click the camera beside its name or **Appearance** in the inspector or Wiki. Choose art, an icon or a project image, or upload a PNG, JPEG or WebP up to 10 MB. Check the centered square crop and choose **Save**. You can also choose an image while creating or editing an entity. **Remove** clears the assignment and keeps the project image available for reuse.

The editor stores one 256 × 256 WebP thumbnail per distinct upload under `images/<id>.md`. The original stays on your device. The image counts toward the existing v1 project size limit. A v2 copy stores these images in the portraits collection.

**Category shape** applies to all nodes in that category. Use **Project → Categories and attributes** to change a category independently of a selection or choose its shape when creating it. Subcategories start with **Inherit**. An explicit choice, including **Circle**, overrides the nearest ancestor. You can try the temporary [appearance demo](http://localhost:4242/home/?kit=appearance) on the default Home server. Reloading the demo resets its edits.

## Desktop folders

Run `npm start` to open Home or `npm start -- --project /path/to/project` to open a graph directly. The start and package commands build the same local Home assets.

- **Blank project** creates a v2 project containing just `project.md`. Select **Choose an empty folder** or keep the default private location under `Projects` in the LORE profile. Click the project name to rename it. Open **Commands** with ⌘ K or Ctrl K for **UI kit**, **Open project** and **Open in browser**.
- **Open folder** opens a v1 or v2 project in place. **New project** (+) → **Legacy blank (v1)** and the four starters ask for an empty folder and open the original editor.
- In the original editor, save with ⌘ S or Ctrl S. **Save to a new folder** writes a separate copy and switches to it. **Open in browser** starts a preview for the current folder. Returning Home or switching folders stops that preview. **Connect MCP** provides configuration for the saved files in the active folder.
- Use the arrow beside the editor logo or **Project → Home** to return. Cancel the discard prompt to keep editing. The desktop profile stores recent folder paths, names, stars and timestamps in `recent-projects.json`. Home receives project summaries and opaque IDs. On upgrade the previous last folder appears in the list. If a folder has moved, choose **Open folder** to select its new location.

## Browser drafts

Run `npm run home` for a standalone browser library. To print the URL without opening a tab, run `npm run home -- --no-open`.

The library uses [localhost on port 4242](http://localhost:4242/home/). The server binds IPv4 loopback and serves only the launcher and its static assets. An occupied port causes startup to fail. To deliberately select another origin, build with `npm run home:build` and run `node bin/lore.cjs home --port 4243 --no-open`.

- The browser library retains v1 drafts. **New project** (+) → **UI kit** opens the in-memory component catalog. Choose **Blank project** or one of the four starters, enter a name and select **Create project**. Each creation has its own ID, even if names match. Use the arrow beside the editor logo to return Home. Search with ⌘ K or Ctrl K.
- **Open folder** imports a copy of the selected v1 Markdown project. The browser stores no folder grant. To export your edits, open the project menu and choose **Save to folder** in a supported browser or **Download ZIP**. Choose an empty folder for a new export. The folder connection ends when you leave the editor.
- The browser keeps summaries and Markdown bundles in separate stores in the IndexedDB database `lore.projects`. Stars are stored with summaries. The list or grid preference uses `localStorage`. The legacy direct-file draft keeps its own storage key. Different browsers, profiles and ports have separate libraries. Clearing site data or ending a private session can delete drafts. Export backups for important work.
- Applying edits saves the draft automatically. Pending and failed saves trigger a warning before leaving the page. If storage fails, keep the editor open and retry Home after freeing storage or download the latest ZIP. If another tab has already saved the project, download a ZIP and import its extracted folder as an independent copy.
- Run `npm run preview -- <project>` to build the UI and open an authenticated preview. Use `npm run studio:build` before invoking `lore preview <project>` directly on v2. The direct-file editor at `prototype/index.html` and an unbuilt v1 preview have basic controls only. The preview stays on its own origin at 127.0.0.1 and only serves the specified project.

## Editing an entity

In Wiki, select **Edit** below the article title. The category tree stays open on wide screens. Edit the title, description, parent, category, tags, field values, outgoing links and history in place. **Save** applies the draft. **Cancel** or navigation asks before discarding changes. In a desktop folder or a scoped preview, ⌘ S or Ctrl S applies the article and writes the project to disk, including while a JSON field is expanded.

Use **Attributes and tags** in Wiki or **Edit** in the inspector or node menu for a side panel. **Create entity**, **Add child** and **Add relation** use the same panel. Search a picker by typing, move with the arrow keys and press Enter to choose. Escape closes the picker first and returns focus to its field. A second Escape cancels the edit.

Press Enter or comma to add a tag. Leaving the tag field also applies it. The numbered controls set a relation’s weight from 1 to 5. Use **Save** or **Create** to apply changes to the current draft. In a desktop folder or a single-project preview, save the project separately to write those changes to disk.

## Booking API

Create an **Architecture** project or visit **UI kit → Booking API** for a temporary copy. Previously saved projects keep their existing data. Select **Booking API** to browse its four methods. Open **Create booking** to inspect the required header, request fields and JSON, then choose **409** to see the seat conflict. Follow the links to **Capacity service** or **Seat ledger**. The examples are local documentation. Selecting an operation sends no HTTP request.

Each method is an editable entity in **API methods** with a service as its parent. The list and detail views read the same six category fields. Parameters are an array of objects containing name, in, type, description and required. Responses map status codes to a title, optional headers, optional JSON body and optional schema. Omit the body for 204. Unrecognized structures are displayed as source. In an unbuilt direct-file preview, method attributes remain available as plain text.

Open [Create booking in Wiki](http://localhost:4242/home/?kit=api#method-create-booking) with the Home server running. Select **Edit**. CodeMirror handles the three JSON fields and any user-defined text attribute whose name contains the word JSON. Expand a field to edit it in a larger window. Escape returns to the form. **Format** keeps large numbers and escaped strings intact. Syntax errors in changed JSON block saving until corrected. Reloading the temporary example discards changes.

## Table views

Open **View as table** on an article to see its links and children, just its children, or a category. For a project-wide list use **Table views** in the project menu. **New view** and **Save as** give each view its own name, source, category, column order, headers and editors. An entity can appear in many views. Changes to its fields appear everywhere.

For a staff list, select or create **Employees**, open **Columns** and rename the Name header to Employee. Add a text attribute for Role, an integer for Years and a reference for Manager. **Paste rows** accepts one name per line or tab-separated spreadsheet cells. Check the header setting and preview, map the source columns and skip unwanted ones. A manager may appear later in the same batch. Use an ID for ambiguous names. Fix invalid rows before adding the batch. **Discard row** removes a new draft entry. Existing records survive removing a link or hiding a column.

Choose **Save** to apply all rows and views to the project. **Undo table changes** in the project menu restores the previous state until the next edit, reload or host save. Explicit **Cancel** discards the table draft. The v1 project stores view definitions in `project.md`. Field definitions stay with the owning category. On v2 import, the original view definitions are retained as legacy metadata with a warning, pending conversion to native sheets.

## Database columns

Open a table in the inspector or Wiki. Click a **Type** cell and start typing to filter SQL types. Choose a suggestion with the mouse or the arrow keys and Enter. To keep a custom type such as `numeric(12, 2)` or `app.Status[]`, type it and press Enter or Tab without selecting a suggestion. Escape cancels the draft. LORE preserves case and parameters and trims surrounding whitespace. These values document the schema. Editing them does not run SQL.

Select **…** at the end of a row to see column actions. Set **Reference** to **None** to remove the foreign key alone. **Delete column** previews the affected links and requires confirmation. **Undo** restores the last column edit, including removed links. An authored Wiki mention, child entity or other required reference must be resolved before deletion.

## Integration and checks

`npm run home:build` type-checks the source and bundles production assets under the ignored `prototype/build/` directory. Hosts can load `home.css` and `home.js` via local script and link tags, including on file URLs. Call `LoreHome.mount(element, adapter)` to render the library. It returns an unmount callback. The `HomeAdapter` contract in [library.ts](./library.ts) supplies metadata, starters, location and actions. A host opens the editor on successful creation, folder selection or project selection. Rejected promises show errors in Home. The browser-specific v1 bridge lives in [main.tsx](./main.tsx).

The [shared controls](../kit/Controls.tsx) and [entity drawer](../editor/EntityDrawer.tsx) are included in the Home bundle for both browser and Electron. The build also produces an editor-only `editor.js` and `editor.css` for authenticated previews. A preview started without these assets uses the direct-file form. The preview never serves the library bundle.

Run `npm run test:editor` to exercise the live drawer in browser drafts and a disposable single-folder preview. Set `LORE_EDITOR_SHOTS=.cache/editor` to capture the editor and its open category picker at 390, 1024 and 1440 px.

Run `npm run test:browser` for the v2 studio in both hosts. Run `npm run test:desktop` for Electron with temporary folders, a disposable profile and native dialogs stubbed inside the test process. Run `npm run test:home` with Chrome installed or set `CHROMIUM_PATH` to a local Chromium executable. The browser tests use temporary loopback ports and isolated contexts. Run `npm test` for the full Node suite.
