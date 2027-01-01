---
lore: 2
kind: entity
id: loc-coast
name: Cinder Coast
category: cat-place
description: A strip of volcanic sand under the lighthouse. Low tide opens a cave with driftglass.
attributes:
  danger: risky
  mood: Black sand and gulls
relations:
  - id: edge-3
    type: rel-road
    target:
      project: project-emberfall
      id: loc-lighthouse
    weight: 2
    attributes:
      way: Broken stairs
folder: folder-shore
---
