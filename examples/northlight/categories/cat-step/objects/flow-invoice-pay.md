---
lore: 2
kind: entity
id: flow-invoice-pay
name: Pay and record
category: cat-step
parent: flow-invoice
order: 5
step:
  type: action
  action:
    name: Prepare the payment
attributes:
  owner:
    project: project-northlight
    id: pos-accountant
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-done
    weight: 1
---
Debit **Supplier debts**, credit **Bank**. This sample never contacts a bank.