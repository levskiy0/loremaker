---
lore: 2
kind: relation
id: rel-references
name: references
source: cat-column
target: cat-column
attributes:
  - key: onDelete
    name: On delete
    type: enum
    options:
      - key: restrict
        name: Restrict
      - key: cascade
        name: Cascade
      - key: set-null
        name: Set null
---
