---
lore: 2
kind: entity
id: col-stock-product-id
name: product_id
category: cat-column
parent: tbl-stock
order: 1
attributes:
  sqlType: bigint
  primaryKey: true
relations:
  - id: edge-4
    type: rel-references
    target:
      project: project-market
      id: col-products-id
    weight: 2
    attributes:
      onDelete: cascade
---
