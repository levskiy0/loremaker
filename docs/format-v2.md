# Editing a LORE v2 folder

An empty project needs only `project.md`. Start with a unique project ID and a
name. A new project uses a lowercase `project-` prefix and a fresh UUID. The
first graph needs no sheet file until you save it.

```markdown
---
lore: 2
kind: project
id: project-7bcd32ac-d88a-44ab-a5ca-fddcc3492f21
name: Shop
modules: []
---
```

Enable optional features with stable keys such as `modules: [scenarios, progression]`.
Keep both off by default. Preserve the same IDs when renaming labels or changing
display settings. Each document ID belongs to one project-wide namespace.
Use lowercase prefixed UUIDs for new records, such as `ent-<uuid>`. Short fixture
IDs also work. IDs and module keys start with a lowercase ASCII letter or digit
and may continue with lowercase letters, digits, hyphens and underscores.

## Files and kinds

Paths are relative to the folder containing the manifest. The `kind`, `id` and
entity `category` must agree with the file location.

| Kind | Path | Purpose |
| --- | --- | --- |
| `project` | `project.md` | Manifest, project links, enabled modules |
| `type` | `types/<id>.md` | Composite or enum type |
| `field` | `fields/<id>.md` | Reusable field or bundle |
| `category` | `categories/<id>/category.md` | Schema, parent category and allowed children |
| `entity` | `categories/<category>/objects/<id>.md` | Explicit values, ownership, outgoing relations and article |
| `relation` | `relations/<id>.md` | Relation definition and constraints |
| `cohort` | `cohorts/<id>.md` | Selection or predicate |
| `sheet` | `sheets/<id>.md` | Reserved for saved views |
| `collection` | `assets/<id>/collection.md` | Reserved for asset collections |
| `template` | `templates/<id>.md` | Declarative template |
| `plan` | `plans/<id>.md` | Plan and targets |
| `proposal` | `proposals/<id>.md` | Reserved for drafts pending human review |

Keep asset files inside their collection at `assets/<collection-id>/<asset-id>.<ext>`.
Use relative paths confined to that directory. Keep indexes, grants, secrets,
event history and recovery data outside the project.

## Editing rules

- Save UTF-8 text with LF or CRLF line endings. A leading BOM is accepted.
  Put `---` on the first line and on a line of its own after the YAML mapping.
  Mark the mapping with the top-level numeric key `lore: 2`. A JSON object
  also works as YAML. The reader leaves unmarked notes alone and reports
  unsupported versions or invalid marked files.
- Everything after the closing line is the Markdown article. Keep fences,
  blank lines, trailing spaces and the original language. The reader never
  rewrites a file. A formatted save regenerates the YAML header and keeps
  the article intact. Reserve `body` for the article outside the header.
- The whole document may occupy **2 MiB** including delimiters and the
  optional BOM. The header between the delimiter lines may occupy **128 KiB**
  including its final line ending. Values can nest up to **16** maps or
  sequences below the top-level mapping.
- Use unique string keys, plain data and finite numbers. Quote exact decimals
  and large integers, for example `"1299.00"` and `"9007199254740993"`.
  Integer values outside ±9,007,199,254,740,991 are rejected. Avoid aliases,
  cycles, explicit YAML tags, merge keys, `__proto__`, `constructor` and
  `prototype`.

## Column example

Save this record in `categories/column/objects/col-orders-user.md`. Its
`category` supplies the schema. Its `parent` is the owning table entity.
The foreign key points to another column using its project ID and entity ID.

```markdown
---
lore: 2
kind: entity
id: col-orders-user
category: column
name: user_id
parent: tbl-orders
order: 20
attributes:
  sqlType: uuid
  nullable: false
relations:
  - id: fk-orders-user
    type: foreign-key
    target: {project: shop, id: col-users-id}
    weight: 4
    attributes: {onDelete: restrict}
---
References the account that placed the order.
```
