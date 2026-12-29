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
  action:
    name: Mira does not know
    simulate:
      told:
        value: false
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-result
    weight: 1
---
She does not believe you. In the second quest you go alone.