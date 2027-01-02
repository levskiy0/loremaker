---
lore: 2
kind: entity
id: qst-captain-down
name: Is the captain down?
category: cat-step
parent: qst-captain
order: 6
step:
  type: condition
  when:
    op: lte
    left:
      input: captain
    right:
      value: 0
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-won
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-hurt
    weight: 1
    outcome: "false"
---
