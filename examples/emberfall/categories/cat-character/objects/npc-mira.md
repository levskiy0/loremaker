---
lore: 2
kind: entity
id: npc-mira
name: Mira Holt
category: cat-character
description: Built the lens of the old lighthouse. Teaches Ash to read light.
attributes:
  role: Lampwright
  height: 164
  wants: The lighthouse lit again
  home:
    project: project-emberfall
    id: loc-port
relations:
  - id: edge-7
    type: rel-lives
    target:
      project: project-emberfall
      id: loc-port
    weight: 2
    attributes: {}
  - id: edge-8
    type: rel-knows
    target:
      project: project-emberfall
      id: npc-warden
    weight: 2
    attributes:
      how: Former partner
---
