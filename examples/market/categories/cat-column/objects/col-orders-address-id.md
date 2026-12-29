---
lore: 2
kind: entity
id: col-orders-address-id
name: address_id
category: cat-column
parent: tbl-orders
order: 3
attributes:
  sqlType: bigint
relations:
  - id: edge-6
    type: rel-references
    target:
      project: project-market
      id: col-addresses-id
    weight: 2
    attributes:
      onDelete: restrict
---
