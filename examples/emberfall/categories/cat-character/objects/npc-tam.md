---
lore: 2
kind: entity
id: npc-tam
name: Tam
category: cat-character
description: Owns the Kestrel and lends it with a long list of rules.
attributes:
  role: Ferryman
  height: 181
  wants: A quiet season
  home:
    project: project-emberfall
    id: loc-port
relations:
  - id: edge-11
    type: rel-lives
    target:
      project: project-emberfall
      id: loc-port
    weight: 2
    attributes: {}
  - id: edge-12
    type: rel-knows
    target:
      project: project-emberfall
      id: hero-ash
    weight: 2
    attributes:
      how: Lent the ship
---
