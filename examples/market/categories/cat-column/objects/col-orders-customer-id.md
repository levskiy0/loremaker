---
lore: 2
kind: entity
id: col-orders-customer-id
name: customer_id
category: cat-column
parent: tbl-orders
order: 2
attributes:
  sqlType: bigint
relations:
  - id: edge-5
    type: rel-references
    target:
      project: project-market
      id: col-customers-id
    weight: 2
    attributes:
      onDelete: restrict
---
