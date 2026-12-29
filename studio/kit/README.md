# LORE editor controls

## Local Storybook

Run `npm run kit:build` to build the standalone catalog in `dist/storybook`. Serve that folder with `npx vite preview --outDir dist/storybook --host 127.0.0.1` and open the local URL Vite prints. The build uses local assets with telemetry and update notifications disabled. Run `npm run test:ui` for the jsdom tests. Browser tests have separate commands.

The **Catalog** story shares the editor examples below. **Default** opens the category picker in a dialog. In **Active**, open **Use template** with Enter, then press Right to enter the submenu. Escape returns to the parent command, then the trigger, then the page. **Relations** and **Legend** show controlled graph inputs. **Structured Data** uses the same CodeMirror editor as the API fields.

Run `npm run test:kit:browser` with local Chrome or set `CHROMIUM_PATH`. This builds Storybook and checks the **Initially Open** story in native modal dialogs, including keyboard focus and Escape. It also checks local-only loading and visible scrollbars at 390, 1024 and 1440 px.

## Home catalog

Run `npm run home -- --no-open` and open the [interactive UI kit](http://localhost:4242/home/?kit). The same catalog opens at `?kit=overview`. Press Cmd K or Ctrl K to find a component. Enter opens the first match. The examples live in memory and never open the project library or a folder. **Reset examples** or a reload restores the initial controls.

Edit the **orders** table with Enter to apply, Tab to continue and Escape to cancel. Select rows to remove them. **Undo** restores the previous data and selection. On narrow screens use the details button at the end of a row to edit its key, nullability, default and reference.

The [entity editor](http://localhost:4242/home/?kit=entity) opens the **Capacity service** sheet. Try a searchable picker, add a tag and choose **Save**. Changes appear in the controls behind the sheet. Choose **Edit entity** to reopen it or **Edit category attributes** to try the schema editor. The [inspector](http://localhost:4242/home/?kit=inspector) opens a temporary database. Follow a relation and open its target in the Wiki.

The [Story example](http://localhost:4242/home/?kit=appearance) opens Tess. Choose **Appearance → Icons** to browse nine groups of offline symbols. Search by name or alias, such as `k8s`. Enter selects the first match, with exact names first. Arrow keys move within the results and Tab leaves the grid. Save to preview the change on the graph and in the Wiki.

The graph's left toolbar groups selection, panning, creation, node actions and graph scope. Open the project menu and choose **Table views → Cast** to compare the two characters and edit dates or scores. The example resets on reload.

## Try the component families

On phones and tablets, open **Menu** to search. Search also understands individual control names such as `float`, `multiselect`, `tooltip`, `tree`, `modal` and `toast`. A modal keeps its own keyboard focus.

| Search for | What to try |
|---|---|
| Prefix | Clear the required file name or enter a slash to see validation. Change the date, time and slider to update the summary. |
| Multiselect | Choose several reviewers with Enter. Press Enter again to remove a choice, Escape to return, or **Clear Reviewers** to start over. |
| Split | Add a note from a template using the arrow beside **Add note**. Use Right to open a submenu and Left or Escape to return. Sort the notes and switch between List and Grid. |
| Tree | Use Up and Down to move between folders, Left and Right to collapse or expand, and Enter to select. Navigate back with the breadcrumb or switch tabs with the arrow keys. |
| Modal | Open the drawer and edit the title and stage. Escape closes the picker first, then discards the draft. Save to update the preview. Cancel or confirm the archive action. |
| Toast | Pick a feedback state and show its message as a dismissible toast. Loading previews a skeleton and progress bar for three seconds, then returns to Ready. |

## Controlled examples

- In [ColumnGrid](ColumnGrid.tsx), use `types="text"` for [editable SQL suggestions](SqlTypeCell.tsx) or pass a string array for a closed list. The [Database example](../home/README.md#database-columns) uses editable suggestions in both densities.
- [Grid](Grid.tsx) renders typed rows with stable IDs, selection and 50 rows per page. Supply columns with render functions. In compact mode the fields marked `detail` move to an expandable row. Selection, removal, addition and undo are optional callbacks. Return the new row ID from `onAdd` to focus its name.
- [ColumnGrid](ColumnGrid.tsx) supplies database cells. Its host owns the rows, selection, targets and transaction history. Pass unavailable field names in `hidden`. `validateColumn` rejects blank and duplicate names. `onEdit(id, patch)` accepts a change synchronously or returns a message for the cell. The key and reference target ID can change independently.
- [Combobox](Controls.tsx) accepts a single string ID. Use `MultiSelect` or pass `multiple` with an array of stable IDs for searchable multiple selection. The caller owns the selection even while the menu stays open. Set `open` and `onOpenChange` to control dismissal.
- [Dialog, Drawer and Menu](Overlays.tsx) take `open` and `onOpenChange`. Pass `title` to a dialog or drawer and mark the first editable control with `data-initial-focus`. A menu takes a `label` and the same `commands` as a split button.
- [Collection](Collection.tsx) exports the existing grid and tree controls. `EdgeEditor` edits a relation type, target ID and weight. Pass extra edge fields as children. `GraphLegend` filters by visible category IDs. `Feedback` announces status changes and exposes error and forbidden states as alerts.
- [RadioGroup](Inputs.tsx) uses the same native keyboard behavior for standard and `segmented` options. `AffixedInput` takes a prefix and suffix around a native input. Keep its accessible label and validation on the input.
- [Tabs, Tree and Breadcrumb](Patterns.tsx) accept selected IDs and change callbacks. Tree also takes expanded IDs. Pair them with `Pager` for compact views. The default page size is 50 and the maximum is 100.
- [SplitButton](Patterns.tsx) accepts a primary action and commands. Supply `run` for an action or `items` for a submenu. See [Examples](Examples.tsx) for tooltip buttons, popovers and toasts.
- [Modal and Confirmation](Overlays.tsx) use native dialogs inside the caller’s React tree. Mount them when open. Unmount them on cancellation or completion to return focus to the invoking control.
- [NumberInput](Inputs.tsx) takes a committed string, `integer` or `decimal` mode and decimal strings for bounds and step. Enter or blur commits a valid draft, including an empty string to clear it. Both decimal separators are accepted. Escape restores the last committed value. The steppers and arrow keys use exact decimal increments.

Use the same right-hand sheet for an entity, category or field. A category owns its definitions. An inherited row edits the original definition and returns to the selected child. Values already entered on an entity stay with that entity.

```text
Categories and attributes        ×     ← Edit attribute                 ×
                                       ● Weapons and its subcategories
Category       ● Weapons › Swords ▾
+ Add category   + Add subcategory     Damage
                                       Add a description…
Attributes  2     + Add attribute      ──────────────────────────────────
                                       Value type          Number       ▾
● Weapons › Swords                     Kind                Property     ▾
  Finish                Choice   ›     Wiki article        None         ▾
                                       ──────────────────────────────────
● Inherited from Weapons               Default             12
  Damage                Number   ›     Unit                HP
                                       Minimum             0.5
                                       Maximum             100
```

## Assemble a sheet

Use `showDrawer` with the host’s existing `#dialog`. The native modal keeps focus inside the sheet and holds project refreshes until it closes. Pass `onBack` for a nested screen. Keep validation and save decisions in the caller. A form button defaults to `type="button"`, so opening a picker cannot submit the form.

```tsx
import { useState } from 'react'
import { Layers3 } from 'lucide-react'
import { Combobox, Field, type Option } from './Controls'
import { Drawer, showDrawer } from './Overlays'

function CategoryForm({ categories, close, save }: {
  categories: Option[], close: () => void, save: (id: string) => void
}) {
  const [id, setId] = useState('')
  return <Drawer title="Choose category" icon={Layers3} action="Save"
    onClose={close} disabled={!id} onSubmit={() => save(id)}>
    <Field label="Category" htmlFor="category" icon={Layers3}>
      <Combobox id="category" label="Category" value={id}
        options={categories} onChange={setId}/>
    </Field>
  </Drawer>
}
```

Mount the form with `showDrawer(dialog, <CategoryForm categories={categories} close={() => dialog.close()} save={save}/>)`. Use stable IDs and full category paths in option names. Match a field’s `htmlFor` with the control ID. For inline errors pass `error` to `Field` and set the input’s `aria-invalid` and `aria-describedby` to point to `<id>-error`. Put `data-initial-focus` on the first editable input.

## Input patterns

```tsx
<ColorPicker id="color" value={color} onChange={setColor}/>
<TagInput label="Tags" value={tags} onChange={setTags}/>
<TagInput label="Options" item="option" value={choices} onChange={setChoices}/>
<Weight value={weight} onChange={setWeight}/>
```

- Press Enter, Space, an arrow or a letter on a combobox. Type to filter, use Up and Down to move, then Enter to commit. Escape restores the previous value and focus. Tab continues through the form. A picker shows up to 50 rows per page.
- Enter, comma or leaving the input commits a chip. Tab to its remove button and press Enter to delete it. Tags normalize leading hashes. Choice labels preserve them, including `#Bronze`.
- Use arrow keys to select a color or weight. Type an exact six-digit hex color with its leading hash in the adjacent box.
- Activate an attribute row with Enter or Space. Escape returns from a nested editor to the invoking row. A second Escape leaves the list. A picker consumes Escape first.
- Use `step="any"` on numeric inputs. Apply `numberError` for integer ranks and bounds, including a fractional minimum. Keep a partial number distinct from a cleared field.

Use [EntityDrawer](../editor/EntityDrawer.tsx) and [SchemaDrawer](../editor/SchemaDrawer.tsx) as complete examples. Both bundles load [tokens.css](tokens.css). Keep editor-specific layout in [editor.css](../editor/editor.css).

## Inspect the live UI

Run `npm run test:kit` from the repository root with local Chrome or set `CHROMIUM_PATH`. This builds both bundles and checks board hover, schema editing, entity editing, the inspector and all interactive catalog families on temporary ports. To also capture screenshots at mobile, tablet and desktop widths, use the following command.

```sh
LORE_PATTERN_SHOTS=.cache/patterns LORE_CATALOG_SHOTS=.cache/catalog LORE_EDITOR_SHOTS=.cache/editor LORE_SCHEMA_SHOTS=.cache/schema LORE_KIT_SHOTS=.cache/kit npm run test:kit
```

## Check for regressions

Run `npm run test:visual` to compare the catalog, inspector, expanded column
details and Wiki with reviewed images at 390, 1024 and 1440 px. The reference
platform is macOS 26.6.2 on Apple silicon with Chrome 159.0.8154.113.
Run `npm run test:mutations` to check that an incorrect comma conversion and
a lost SQL type after reload each fail their own assertion. See the
[quality checks](../../test/quality/README.md) for the full case list, visual
probe and image review procedure.
