---
lore: 2
kind: entity
id: col-products-category-id
name: category_id
category: cat-column
parent: tbl-products
order: 2
attributes:
  sqlType: bigint
relations:
  - id: edge-3
    type: rel-references
    target:
      project: project-market
      id: col-categories-id
    weight: 2
    attributes:
      onDelete: restrict
---
