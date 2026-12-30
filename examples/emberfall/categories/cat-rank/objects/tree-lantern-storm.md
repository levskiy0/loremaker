---
lore: 2
kind: entity
id: tree-lantern-storm
name: Storm flame
category: cat-rank
parent: tree-lantern
order: 9
symbol: cloud-lightning
attributes:
  calm: 15
progression:
  maxRank: 1
  cost: 2
  size: notable
relations:
  - id: edge-33
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-quiet
    weight: 2
    attributes:
      rank: 1
  - id: edge-34
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-oil
    weight: 2
    attributes:
      rank: 1
---
No wind puts it out.