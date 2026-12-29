---
lore: 2
kind: entity
id: rule-email
name: One account per email
category: cat-rule
attributes:
  kind: unique
  expression: unique (lower(email))
relations:
  - id: edge-11
    type: rel-guards
    target:
      project: project-market
      id: col-customers-email
    weight: 2
    attributes: {}
---
