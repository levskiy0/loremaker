---
lore: 2
kind: entity
id: tree-ash-climb
name: Cliff runner
category: cat-rank
parent: tree-ash
order: 2
progression:
  maxRank: 1
  cost: 2
relations:
  - id: edge-18
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-ash-steps
    weight: 2
    attributes:
      rank: 1
---
Climb without a rope.