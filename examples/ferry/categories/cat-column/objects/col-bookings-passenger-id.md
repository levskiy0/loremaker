---
lore: 2
kind: entity
id: col-bookings-passenger-id
name: passenger_id
category: cat-column
parent: tbl-bookings
order: 2
attributes:
  sqlType: uuid
relations:
  - id: edge-23
    type: rel-references
    target:
      project: project-ferry
      id: col-passengers-id
    weight: 1
    attributes:
      onDelete: restrict
---
