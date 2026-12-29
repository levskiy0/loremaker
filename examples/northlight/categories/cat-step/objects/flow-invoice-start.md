---
lore: 2
kind: entity
id: flow-invoice-start
name: An invoice arrives
category: cat-step
parent: flow-invoice
order: 0
step:
  type: start
attributes:
  owner:
    project: project-northlight
    id: pos-manager
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-enter
    weight: 1
---
