---
lore: 2
kind: entity
id: tree-lantern-far
name: Far light
category: cat-rank
parent: tree-lantern
order: 5
symbol: compass
attributes:
  sight: 8
progression:
  maxRank: 2
  cost: 1
relations:
  - id: edge-28
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-glass
    weight: 2
    attributes:
      rank: 1
---
Shows the next reef early.