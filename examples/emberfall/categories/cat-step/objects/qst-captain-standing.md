---
lore: 2
kind: entity
id: qst-captain-standing
name: Are you down?
category: cat-step
parent: qst-captain
order: 8
step:
  type: condition
  when:
    op: lte
    left:
      input: health
    right:
      value: 0
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-lost
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-sabre
    weight: 1
    outcome: "false"
---
