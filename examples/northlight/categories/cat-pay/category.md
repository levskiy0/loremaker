---
lore: 2
kind: category
id: cat-pay
name: Payroll
color: "#c0aaf8"
symbol: calendar-days
attributes:
  - key: from
    name: From
    type: date
  - key: to
    name: To
    type: date
  - key: total
    name: Total
    type: decimal
    precision: 2
    unit: EUR
    min: "0"
  - key: state
    name: Status
    type: enum
    options:
      - key: planned
        name: Planned
      - key: paid
        name: Paid
    default: planned
presentation:
  kind: profile
  status: state
  facts:
    - from
    - to
    - total
---
