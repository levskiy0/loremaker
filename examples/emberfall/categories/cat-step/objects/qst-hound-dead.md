---
lore: 2
kind: entity
id: qst-hound-dead
name: Is the hound beaten?
category: cat-step
parent: qst-hound
order: 2
step:
  type: condition
  when:
    op: lte
    left:
      input: hound
    right:
      value: 0
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-hound-won
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-hound-bite
    weight: 1
    outcome: "false"
---
