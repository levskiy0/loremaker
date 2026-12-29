---
lore: 2
kind: entity
id: qst-lighthouse-truth
name: Mira sits down
category: cat-step
parent: qst-lighthouse
order: 5
step:
  type: action
  action:
    name: Mira knows
    simulate:
      told:
        value: true
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-result
    weight: 1
---
She is quiet for a long time. Then she hands you her own key. In the second quest she comes along.