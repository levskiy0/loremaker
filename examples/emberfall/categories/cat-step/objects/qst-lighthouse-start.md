---
lore: 2
kind: entity
id: qst-lighthouse-start
name: Mira asks for help
category: cat-step
parent: qst-lighthouse
order: 0
step:
  type: start
  speaker:
    project: project-emberfall
    id: npc-mira
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-climb
    weight: 1
---
The lamp was fine. Somebody took the lens. Go and look before the tide does.