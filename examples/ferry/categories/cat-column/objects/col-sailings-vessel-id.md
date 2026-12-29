---
lore: 2
kind: entity
id: col-sailings-vessel-id
name: vessel_id
category: cat-column
parent: tbl-sailings
order: 2
attributes:
  sqlType: text
relations:
  - id: edge-21
    type: rel-references
    target:
      project: project-ferry
      id: col-vessels-id
    weight: 2
    attributes:
      onDelete: restrict
---
