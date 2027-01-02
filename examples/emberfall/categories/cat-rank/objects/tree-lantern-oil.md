---
lore: 2
kind: entity
id: tree-lantern-oil
name: Whale oil
category: cat-rank
parent: tree-lantern
order: 4
symbol: flask-conical
attributes:
  oil: 8
progression:
  maxRank: 2
  cost: 1
relations:
  - id: edge-28
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-wick
    weight: 2
    attributes:
      rank: 1
---
Burns longer with every rank.