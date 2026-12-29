---
lore: 2
kind: entity
id: mig-status
name: Order status as an enum
category: cat-migration
order: 1
attributes:
  state: applied
  starts: 2026-02-02
  ends: 2026-02-04
  risk: Short lock on orders
relations:
  - id: edge-13
    type: rel-changes
    target:
      project: project-market
      id: tbl-orders
    weight: 2
    attributes: {}
---
