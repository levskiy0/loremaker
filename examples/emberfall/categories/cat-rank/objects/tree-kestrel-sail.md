---
lore: 2
kind: entity
id: tree-kestrel-sail
name: Storm sail
category: cat-rank
parent: tree-kestrel
order: 1
progression:
  maxRank: 2
  cost: 1
relations:
  - id: edge-21
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-kestrel-hull
    weight: 2
    attributes:
      rank: 1
---
+2 knots per rank.