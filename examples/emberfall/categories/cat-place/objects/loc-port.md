---
lore: 2
kind: entity
id: loc-port
name: Port Ember
category: cat-place
description: The last harbour that still keeps a fire at night. Everyone here owes somebody a delivery.
attributes:
  danger: safe
  mood: Warm lamps, cold sea
relations:
  - id: edge-1
    type: rel-road
    target:
      project: project-emberfall
      id: loc-coast
    weight: 2
    attributes:
      way: Coast path, one hour
  - id: edge-2
    type: rel-road
    target:
      project: project-emberfall
      id: loc-deep
    weight: 2
    attributes:
      way: By ship only
folder: folder-shore
---
