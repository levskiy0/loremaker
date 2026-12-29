---
lore: 2
kind: category
id: cat-hero
name: Playable
parent: cat-character
color: "#f5c65d"
symbol: star
attributes:
  - key: level
    name: Level
    type: integer
    min: 1
    max: 20
    default: 1
  - key: trust
    name: Trust of Port Ember
    type: integer
    min: 0
    max: 10
    default: 0
presentation:
  kind: profile
  subtitle: role
  facts:
    - level
    - trust
    - home
---
