---
lore: 2
kind: entity
id: qst-deep
name: Into the Quiet Deep
category: cat-process
order: 2
attributes:
  summary: Bring the lens home, or leave it
  coins: 150
  xp: 400
scenario:
  inputs:
    - key: told
      name: Mira knows the truth
      type: boolean
      required: true
  variables: []
  outputs: []
  requires:
    op: all
    of:
      - op: eq
        left:
          completed:
            project: project-emberfall
            id: qst-lighthouse
        right:
          value: true
      - op: gte
        left:
          field:
            ref: subject
            path: level
        right:
          value: 3
relations:
  - id: edge-15
    type: rel-appears
    target:
      project: project-emberfall
      id: loc-deep
    weight: 3
    attributes: {}
  - id: edge-16
    type: rel-appears
    target:
      project: project-emberfall
      id: npc-warden
    weight: 3
    attributes: {}
---
Opens when **The dark lighthouse** is completed **and** Ash is level 3 or higher. Three endings.