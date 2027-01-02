---
lore: 2
kind: entity
id: tree-lantern-deep
name: A light for the Deep
category: cat-rank
parent: tree-lantern
order: 11
symbol: moon
attributes:
  calm: 30
  sight: -10
progression:
  maxRank: 1
  cost: 3
  size: keystone
relations:
  - id: edge-39
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-truth
    weight: 2
    attributes:
      rank: 1
  - id: edge-40
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-storm
    weight: 2
    attributes:
      rank: 1
---
The Quiet Deep looks back, and does not call.