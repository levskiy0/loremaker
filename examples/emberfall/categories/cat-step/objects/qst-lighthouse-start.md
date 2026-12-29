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
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-climb
    weight: 1
---
"The lamp was fine," says Mira. "Somebody took the lens. Go and look before the tide does."