---
lore: 2
kind: entity
id: col-addresses-customer-id
name: customer_id
category: cat-column
parent: tbl-addresses
order: 2
attributes:
  sqlType: bigint
relations:
  - id: edge-1
    type: rel-references
    target:
      project: project-market
      id: col-customers-id
    weight: 2
    attributes:
      onDelete: cascade
---
