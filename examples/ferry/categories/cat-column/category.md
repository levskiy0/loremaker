---
lore: 2
kind: category
id: cat-column
name: Columns
color: "#80d6ad"
symbol: columns-3
attributes:
  - key: sqlType
    name: SQL type
    type: text
    default: text
  - key: primaryKey
    name: Primary key
    type: boolean
    default: false
  - key: nullable
    name: Nullable
    type: boolean
    default: false
  - key: defaultValue
    name: Default
    type: text
  - key: note
    name: Note
    type: text
presentation:
  kind: column
  type: sqlType
  primaryKey: primaryKey
  nullable: nullable
  default: defaultValue
  note: note
  references: rel-references
---
