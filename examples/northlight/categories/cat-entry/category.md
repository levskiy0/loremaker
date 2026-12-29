---
lore: 2
kind: category
id: cat-entry
name: Ledger
color: "#80d6ad"
shape: square
symbol: book-open
attributes:
  - key: date
    name: Date
    type: date
    required: true
  - key: debit
    name: Debit
    type: reference
    target: cat-account
    required: true
  - key: credit
    name: Credit
    type: reference
    target: cat-account
    required: true
  - key: amount
    name: Amount
    type: decimal
    precision: 2
    unit: EUR
    min: "0"
    required: true
  - key: invoice
    name: Invoice
    type: reference
    target: cat-invoice
---
