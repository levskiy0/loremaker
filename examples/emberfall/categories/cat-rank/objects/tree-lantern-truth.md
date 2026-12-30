---
lore: 2
kind: entity
id: tree-lantern-truth
name: Honest light
category: cat-rank
parent: tree-lantern
order: 8
symbol: scan-eye
attributes:
  sight: 20
progression:
  maxRank: 1
  cost: 2
  size: notable
relations:
  - id: edge-31
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-far
    weight: 2
    attributes:
      rank: 1
  - id: edge-32
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-lantern-quiet
    weight: 2
    attributes:
      rank: 1
---
Footprints show who left them.