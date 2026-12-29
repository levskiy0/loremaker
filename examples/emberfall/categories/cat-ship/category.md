---
lore: 2
kind: category
id: cat-ship
name: Ships
color: "#77c8ef"
shape: hexagon
symbol: ship
attributes:
  - key: crew
    name: Crew
    type: integer
    min: 0
  - key: speed
    name: Speed
    type: integer
    unit: knots
    min: 0
presentation:
  kind: profile
  facts:
    - crew
    - speed
---
