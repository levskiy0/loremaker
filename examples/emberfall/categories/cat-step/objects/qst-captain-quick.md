---
lore: 2
kind: entity
id: qst-captain-quick
name: He draws the sabre
category: cat-step
parent: qst-captain
order: 2
step:
  type: step
  changes:
    - key: blow
      op: set
      by:
        value: 5
    - key: guard
      op: set
      by:
        value: 1
    - key: move
      op: set
      by:
        value: 3
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-fight
    weight: 1
---
Short and fast. He hardly covers himself.