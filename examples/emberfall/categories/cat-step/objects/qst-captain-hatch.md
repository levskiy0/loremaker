---
lore: 2
kind: entity
id: qst-captain-hatch
name: Does he hide?
category: cat-step
parent: qst-captain
order: 10
step:
  type: condition
  when:
    op: eq
    left:
      input: move
    right:
      value: 3
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-shield
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-heavy
    weight: 1
    outcome: "false"
---
