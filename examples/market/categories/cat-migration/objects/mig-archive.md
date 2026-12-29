---
lore: 2
kind: entity
id: mig-archive
name: Archive old payments
category: cat-migration
order: 3
attributes:
  state: planned
  starts: 2026-03-09
  ends: 2026-03-13
  risk: None, copy first
relations:
  - id: edge-16
    type: rel-changes
    target:
      project: project-market
      id: tbl-payments
    weight: 2
    attributes: {}
---
