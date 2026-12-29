---
lore: 2
kind: category
id: cat-invoice
name: Supplier invoices
color: "#f2938c"
shape: square
symbol: receipt-text
attributes:
  - key: number
    name: Number
    type: text
    required: true
  - key: supplier
    name: Supplier
    type: reference
    target: cat-supplier
  - key: issued
    name: Issued
    type: date
  - key: due
    name: Due
    type: date
  - key: state
    name: Status
    type: enum
    options:
      - key: draft
        name: Draft
      - key: waiting
        name: Waiting
      - key: approved
        name: Approved
      - key: paid
        name: Paid
      - key: rejected
        name: Rejected
    default: draft
  - key: total
    name: Total
    type: decimal
    precision: 2
    unit: EUR
    min: "0"
  - key: lines
    name: Lines
    type: list
    items: type-line
  - key: scan
    name: Scan
    type: file
presentation:
  kind: document
  number: number
  party: supplier
  issued: issued
  due: due
  status: state
  lines: lines
  columns:
    - key: item
      label: Item
    - key: quantity
      label: Quantity
    - key: price
      label: Price
  total:
    - quantity
    - price
---
