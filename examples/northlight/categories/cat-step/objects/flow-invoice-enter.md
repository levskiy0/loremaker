---
lore: 2
kind: entity
id: flow-invoice-enter
name: Enter the invoice
category: cat-step
parent: flow-invoice
order: 1
step:
  type: input
  inputs:
    - total
    - matches
attributes:
  owner:
    project: project-northlight
    id: pos-manager
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-northlight
      id: flow-invoice-check
    weight: 1
---
Create a record in **Supplier invoices** and attach the scan.