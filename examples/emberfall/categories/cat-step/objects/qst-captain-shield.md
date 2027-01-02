---
lore: 2
kind: entity
id: qst-captain-shield
name: He hides behind a hatch
category: cat-step
parent: qst-captain
order: 3
step:
  type: step
  changes:
    - key: blow
      op: set
      by:
        value: 3
    - key: guard
      op: set
      by:
        value: 5
    - key: move
      op: set
      by:
        value: 1
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-fight
    weight: 1
---
Most blows will end in the wood. A good moment to breathe.