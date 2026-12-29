---
lore: 2
kind: entity
id: flow-invoice-limit
name: More than 1,000 EUR?
category: cat-step
parent: flow-invoice
order: 3
step:
  type: condition
  when:
    op: gt
    left:
      input: total
    right:
      value: "1000.00"
      type: decimal
      unit: EUR
attributes:
  owner:
    project: project-northlight
    id: pos-accountant
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-decide
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-pay
    weight: 1
    outcome: "false"
---
