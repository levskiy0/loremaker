---
lore: 2
kind: entity
id: flow-invoice
name: Pay a supplier
category: cat-process
description: Small invoices go straight to payment. Anything above 1,000 EUR needs the director.
order: 1
attributes:
  summary: From an invoice in the mailbox to a line in the ledger
scenario:
  inputs:
    - key: total
      name: Invoice total
      type: decimal
      unit: EUR
      required: true
    - key: matches
      name: Matches the order
      type: boolean
      required: true
  variables: []
  outputs: []
---
