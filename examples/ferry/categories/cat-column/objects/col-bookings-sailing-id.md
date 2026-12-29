---
lore: 2
kind: entity
id: col-bookings-sailing-id
name: sailing_id
category: cat-column
parent: tbl-bookings
order: 3
attributes:
  sqlType: text
relations:
  - id: edge-24
    type: rel-references
    target:
      project: project-ferry
      id: col-sailings-id
    weight: 1
    attributes:
      onDelete: restrict
---
