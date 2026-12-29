---
lore: 2
kind: entity
id: qst-lighthouse-result
name: Remember the choice
category: cat-step
parent: qst-lighthouse
order: 7
step:
  type: output
  outputs:
    told:
      input: told
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-end
    weight: 1
---
