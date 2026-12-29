---
lore: 2
kind: entity
id: qst-deep-who
name: Is Mira on board?
category: cat-step
parent: qst-deep
order: 1
step:
  type: condition
  when:
    op: eq
    left:
      input: told
    right:
      value: true
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-deep-together
    weight: 1
    outcome: "true"
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-deep-alone
    weight: 1
    outcome: "false"
---
