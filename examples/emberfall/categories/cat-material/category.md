---
lore: 2
kind: category
id: cat-material
name: Materials
color: "#a9b4c4"
symbol: gem
attributes:
  - key: rarity
    name: Rarity
    type: enum
    options:
      - key: common
        name: Common
      - key: rare
        name: Rare
      - key: unique
        name: Unique
    default: common
  - key: found
    name: Found in
    type: reference
    target: cat-place
---
