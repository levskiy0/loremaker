---
lore: 2
kind: entity
id: col-bookings-seat-id
name: seat_id
category: cat-column
parent: tbl-bookings
order: 4
attributes:
  sqlType: bigint
relations:
  - id: edge-25
    type: rel-references
    target:
      project: project-ferry
      id: col-seats-id
    weight: 2
    attributes:
      onDelete: restrict
---
