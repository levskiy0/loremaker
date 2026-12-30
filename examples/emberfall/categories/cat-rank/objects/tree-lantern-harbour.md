---
lore: 2
kind: entity
id: tree-lantern-harbour
name: The whole harbour
category: cat-rank
parent: tree-lantern
order: 10
symbol: castle
attributes:
  sight: 30
progression:
  maxRank: 1
  cost: 3
  size: keystone
relations:
  - id: edge-35
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-patience
    weight: 2
    attributes:
      rank: 1
  - id: edge-36
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-truth
    weight: 2
    attributes:
      rank: 1
---
Every lamp in Port Ember answers yours.