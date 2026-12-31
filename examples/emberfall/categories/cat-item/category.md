---
lore: 2
kind: category
id: cat-item
name: Items
color: "#73cdb5"
shape: square
symbol: package
attributes:
  - key: material
    name: Material
    type: reference
    target: cat-material
    open: true
  - key: price
    name: Price
    type: integer
    unit: coins
    min: 0
  - key: effect
    name: Effect
    type: text
  - key: blade
    name: Blade length
    type: number
    unit: cm
    min: 0
presentation:
  kind: profile
  subtitle: effect
  facts:
    - material
    - price
---
