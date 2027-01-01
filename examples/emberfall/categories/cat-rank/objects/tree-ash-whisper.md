---
lore: 2
kind: entity
id: tree-ash-whisper
name: Speak to the Deep
category: cat-rank
parent: tree-ash
order: 4
progression:
  maxRank: 1
  cost: 3
relations:
  - id: edge-20
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-ash-memory
    weight: 2
    attributes:
      rank: 1
  - id: edge-21
    type: rel-needs
    target:
      project: project-emberfall
      id: tree-ash-climb
    weight: 2
    attributes:
      rank: 1
---
The Warden answers a question honestly.