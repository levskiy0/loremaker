---
lore: 2
kind: category
id: cat-rule
name: Rules
color: "#c9a5f2"
symbol: shield
attributes:
  - key: kind
    name: Kind
    type: enum
    options:
      - key: check
        name: Check
      - key: unique
        name: Unique
      - key: trigger
        name: Trigger
      - key: convention
        name: Convention
  - key: expression
    name: Expression
    type: text
presentation:
  kind: profile
  subtitle: expression
  status: kind
  facts: []
---
