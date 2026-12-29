---
lore: 2
kind: entity
id: qst-lighthouse
name: The dark lighthouse
category: cat-process
order: 1
mark: flame
attributes:
  summary: Find out why the light went out
  coins: 40
  xp: 120
scenario:
  inputs: []
  variables:
    - key: told
      name: Mira knows
      type: boolean
  outputs:
    - key: told
      name: Mira knows the truth
      type: boolean
relations:
  - id: edge-13
    type: rel-appears
    target:
      project: project-emberfall
      id: loc-lighthouse
    weight: 3
    attributes: {}
  - id: edge-14
    type: rel-appears
    target:
      project: project-emberfall
      id: npc-mira
    weight: 2
    attributes: {}
---
The first quest. It teaches the lantern and asks one honest question. Whatever you answer returns in **Into the Quiet Deep**.