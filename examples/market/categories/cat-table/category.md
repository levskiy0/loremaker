---
lore: 2
kind: category
id: cat-table
name: Tables
color: "#77c8ef"
shape: square
symbol: table-2
renderer: table
children: rows
allowedChildren:
  - cat-column
attributes:
  - key: purpose
    name: Purpose
    type: text
presentation:
  kind: table
  rows: cat-column
  noun: column
  columns:
    - key: name
      label: Name
      type: text
    - key: sqlType
      label: Type
      type: sql
      origin: cat-column
    - key: primaryKey
      label: Key
      type: key
      origin: cat-column
    - key: nullable
      label: Nullable
      type: boolean
      origin: cat-column
    - key: defaultValue
      label: Default
      type: text
      origin: cat-column
    - key: rel-references
      label: References
      type: relation
    - key: note
      label: Note
      type: text
      origin: cat-column
---
