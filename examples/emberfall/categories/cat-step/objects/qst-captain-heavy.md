---
lore: 2
kind: entity
id: qst-captain-heavy
name: He lifts the anchor
category: cat-step
parent: qst-captain
order: 1
step:
  type: step
  changes:
    - key: blow
      op: set
      by:
        value: 8
    - key: guard
      op: set
      by:
        value: 0
    - key: move
      op: set
      by:
        value: 2
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-fight
    weight: 1
---
A slow, heavy swing. It will hurt, and it leaves him open.