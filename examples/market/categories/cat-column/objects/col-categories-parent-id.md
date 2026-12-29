---
lore: 2
kind: entity
id: col-categories-parent-id
name: parent_id
category: cat-column
parent: tbl-categories
order: 2
attributes:
  sqlType: bigint
  nullable: true
relations:
  - id: edge-2
    type: rel-references
    target:
      project: project-market
      id: col-categories-id
    weight: 2
    attributes:
      onDelete: set-null
---
