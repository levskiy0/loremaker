---
lore: 2
kind: entity
id: flow-invoice-check
name: Does it match the order?
category: cat-step
parent: flow-invoice
order: 2
step:
  type: condition
  when:
    op: eq
    left:
      input: matches
    right:
      value: true
attributes:
  owner:
    project: project-northlight
    id: pos-accountant
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-limit
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-return
    weight: 1
    outcome: "false"
---
