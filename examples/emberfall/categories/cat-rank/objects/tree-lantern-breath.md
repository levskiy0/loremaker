---
lore: 2
kind: entity
id: tree-lantern-breath
name: Held breath
category: cat-rank
parent: tree-lantern
order: 3
symbol: heart
attributes:
  calm: 5
progression:
  maxRank: 1
  cost: 1
relations:
  - id: edge-27
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-spark
    weight: 2
    attributes:
      rank: 1
---
The flame does not shake when you do.