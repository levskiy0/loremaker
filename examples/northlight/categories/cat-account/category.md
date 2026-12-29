---
lore: 2
kind: category
id: cat-account
name: Chart of accounts
color: "#73cdb5"
shape: square
symbol: landmark
attributes:
  - key: code
    name: Code
    type: text
    required: true
  - key: type
    name: Type
    type: enum
    options:
      - key: asset
        name: Asset
      - key: liability
        name: Liability
      - key: equity
        name: Equity
      - key: income
        name: Income
      - key: expense
        name: Expense
presentation:
  kind: profile
  subtitle: code
  status: type
  facts: []
---
