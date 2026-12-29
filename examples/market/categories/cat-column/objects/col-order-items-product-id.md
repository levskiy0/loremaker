---
lore: 2
kind: entity
id: col-order-items-product-id
name: product_id
category: cat-column
parent: tbl-order-items
order: 2
attributes:
  sqlType: bigint
  primaryKey: true
relations:
  - id: edge-8
    type: rel-references
    target:
      project: project-market
      id: col-products-id
    weight: 2
    attributes:
      onDelete: restrict
---
