# LORE editor controls

Run `npm run home -- --no-open` and open the [interactive UI kit](http://localhost:4242/home/?kit). The **Capacity service** sheet opens immediately. Try a searchable picker, add a tag and choose **Save**. Changes appear in the controls behind the sheet. Choose **Edit entity** to reopen it or **Edit category attributes** to try the schema editor. **Reset demo** and reloading both restore the example. It lives in memory and never opens the project library or a folder.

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

Run `npm run test:kit` from the repository root with local Chrome or set `CHROMIUM_PATH`. This builds both bundles and checks board hover, schema editing, entity editing and the interactive kit on temporary ports. To also capture the real controls at 390, 1024 and 1440 px, use the following command.

```sh
LORE_EDITOR_SHOTS=.cache/editor LORE_SCHEMA_SHOTS=.cache/schema LORE_KIT_SHOTS=.cache/kit npm run test:kit
```
