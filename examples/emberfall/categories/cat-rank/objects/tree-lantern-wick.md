---
lore: 2
kind: entity
id: tree-lantern-wick
name: Trimmed wick
category: cat-rank
parent: tree-lantern
order: 1
symbol: droplet
attributes:
  oil: 5
progression:
  maxRank: 1
  cost: 1
relations:
  - id: edge-24
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-spark
    weight: 2
    attributes:
      rank: 1
---
The flame stops smoking.