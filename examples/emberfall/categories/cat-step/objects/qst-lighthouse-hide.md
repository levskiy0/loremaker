---
lore: 2
kind: entity
id: qst-lighthouse-hide
name: Mira nods
category: cat-step
parent: qst-lighthouse
order: 6
step:
  type: action
  speaker:
    project: project-emberfall
    id: npc-mira
  action:
    name: Mira does not know
    simulate:
      told: false
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-result
    weight: 1
---
Only gone. Of course. Then go after it alone, if you must.