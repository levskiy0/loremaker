---
lore: 2
kind: category
id: cat-place
name: Places
color: "#e9b872"
shape: hexagon
symbol: map
attributes:
  - key: danger
    name: Danger
    type: enum
    options:
      - key: safe
        name: Safe
      - key: risky
        name: Risky
      - key: deadly
        name: Deadly
    default: safe
  - key: mood
    name: Mood
    type: text
  - key: art
    name: Concept art
    type: image
presentation:
  kind: profile
  subtitle: mood
  status: danger
  facts: []
---
