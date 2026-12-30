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
  speaker:
    project: project-emberfall
    id: npc-mira
  action:
    name: Mira knows
    simulate:
      told: true
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-result
    weight: 1
---
Then I owe him a word. Take my key, and next time I come along.