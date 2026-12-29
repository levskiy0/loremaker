---
lore: 2
kind: entity
id: flow-invoice-decide
name: Director decides
category: cat-step
parent: flow-invoice
order: 4
step:
  type: choice
attributes:
  owner:
    project: project-northlight
    id: pos-director
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-pay
    weight: 1
    outcome: approve
    label: Approve
  - id: then-2
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-return
    weight: 1
    outcome: reject
    label: Reject
---
