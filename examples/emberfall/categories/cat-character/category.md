---
lore: 2
kind: category
id: cat-character
name: Characters
color: "#96aaff"
symbol: users
attributes:
  - key: role
    name: Role
    type: text
  - key: height
    name: Height
    type: integer
    unit: cm
    min: 0
  - key: wants
    name: Wants
    type: text
  - key: home
    name: Home
    type: reference
    target: cat-place
  - key: portrait
    name: Portrait
    type: image
presentation:
  kind: profile
  subtitle: role
  facts:
    - home
    - height
---
