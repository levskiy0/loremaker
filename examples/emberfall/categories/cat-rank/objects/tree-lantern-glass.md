---
lore: 2
kind: entity
id: tree-lantern-glass
name: Clean glass
category: cat-rank
parent: tree-lantern
order: 2
symbol: eye
attributes:
  sight: 5
progression:
  maxRank: 1
  cost: 1
relations:
  - id: edge-26
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-spark
    weight: 2
    attributes:
      rank: 1
---
Light goes further.