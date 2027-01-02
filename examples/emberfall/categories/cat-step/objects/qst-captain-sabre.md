---
lore: 2
kind: entity
id: qst-captain-sabre
name: Does he draw the sabre?
category: cat-step
parent: qst-captain
order: 9
step:
  type: condition
  when:
    op: eq
    left:
      input: move
    right:
      value: 2
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-quick
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-hatch
    weight: 1
    outcome: "false"
---
