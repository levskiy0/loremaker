---
lore: 2
kind: entity
id: col-payments-order-id
name: order_id
category: cat-column
parent: tbl-payments
order: 2
attributes:
  sqlType: bigint
relations:
  - id: edge-9
    type: rel-references
    target:
      project: project-market
      id: col-orders-id
    weight: 2
    attributes:
      onDelete: restrict
---
