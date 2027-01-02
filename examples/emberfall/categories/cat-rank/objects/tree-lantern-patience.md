---
lore: 2
kind: entity
id: tree-lantern-patience
name: A keeper’s patience
category: cat-rank
parent: tree-lantern
order: 7
symbol: hourglass
attributes:
  oil: 15
  calm: 5
progression:
  maxRank: 1
  cost: 2
  size: notable
relations:
  - id: edge-31
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-oil
    weight: 2
    attributes:
      rank: 1
  - id: edge-32
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-far
    weight: 2
    attributes:
      rank: 1
---
The lantern lasts a whole night.