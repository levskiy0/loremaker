---
lore: 2
kind: entity
id: col-order-items-order-id
name: order_id
category: cat-column
parent: tbl-order-items
order: 1
attributes:
  sqlType: bigint
  primaryKey: true
relations:
  - id: edge-7
    type: rel-references
    target:
      project: project-market
      id: col-orders-id
    weight: 2
    attributes:
      onDelete: cascade
---
