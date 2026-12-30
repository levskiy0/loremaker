---
lore: 2
kind: entity
id: npc-warden
name: The Warden
category: cat-character
description: Not evil. His crew followed the light into the Deep and never came back, so he put the light out.
mark: skull
attributes:
  role: Keeper of the Quiet Deep
  height: 198
  wants: Nobody else to follow the light
  home:
    project: project-emberfall
    id: loc-deep
relations:
  - id: edge-9
    type: rel-lives
    target:
      project: project-emberfall
      id: loc-deep
    weight: 2
    attributes: {}
  - id: edge-10
    type: rel-carries
    target:
      project: project-emberfall
      id: itm-lens
    weight: 3
    attributes: {}
---
