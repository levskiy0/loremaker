---
lore: 2
kind: entity
id: mig-reserve
name: Stock reservations
category: cat-migration
order: 2
mark: flag
attributes:
  state: testing
  starts: 2026-02-16
  ends: 2026-02-27
  risk: Backfill takes ten minutes
relations:
  - id: edge-14
    type: rel-changes
    target:
      project: project-market
      id: tbl-stock
    weight: 3
    attributes: {}
  - id: edge-15
    type: rel-changes
    target:
      project: project-market
      id: tbl-orders
    weight: 2
    attributes: {}
---
Adds `stock.reserved` and fills it from unpaid orders. The rule **Reserved never exceeds stock** is switched on after the backfill.