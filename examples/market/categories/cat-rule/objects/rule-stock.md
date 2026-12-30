---
lore: 2
kind: entity
id: rule-stock
name: Reserved never exceeds stock
category: cat-rule
description: Two buyers cannot reserve the last item.
attributes:
  kind: check
  expression: reserved between 0 and on_hand
relations:
  - id: edge-10
    type: rel-guards
    target:
      project: project-market
      id: tbl-stock
    weight: 2
    attributes: {}
---
