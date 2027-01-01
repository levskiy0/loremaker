---
lore: 2
kind: entity
id: qst-hound-fallen
name: Are you down?
category: cat-step
parent: qst-hound
order: 4
step:
  type: condition
  when:
    op: lte
    left:
      input: life
    right:
      value: 0
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-hound-lost
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-hound-round
    weight: 1
    outcome: "false"
---
