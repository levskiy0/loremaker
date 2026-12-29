---
lore: 2
kind: entity
id: col-seats-vessel-id
name: vessel_id
category: cat-column
parent: tbl-seats
order: 2
attributes:
  sqlType: text
relations:
  - id: edge-22
    type: rel-references
    target:
      project: project-ferry
      id: col-vessels-id
    weight: 1
    attributes:
      onDelete: cascade
---
