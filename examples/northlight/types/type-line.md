---
lore: 2
kind: type
id: type-line
name: Invoice line
attributes:
  - key: item
    name: Item
    type: text
    required: true
  - key: quantity
    name: Quantity
    type: integer
    min: 1
  - key: price
    name: Price
    type: decimal
    precision: 2
---
