---
lore: 2
kind: entity
id: tree-lantern-quiet
name: Quiet hands
category: cat-rank
parent: tree-lantern
order: 6
symbol: feather
attributes:
  calm: 8
progression:
  maxRank: 2
  cost: 1
relations:
  - id: edge-28
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-breath
    weight: 2
    attributes:
      rank: 1
---
The lantern makes no sound.