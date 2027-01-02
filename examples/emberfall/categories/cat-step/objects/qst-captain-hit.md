---
lore: 2
kind: entity
id: qst-captain-hit
name: You strike
category: cat-step
parent: qst-captain
order: 5
step:
  type: step
  changes:
    - key: dealt
      op: set
      by:
        input: attack
    - key: dealt
      op: subtract
      by:
        input: guard
    - key: captain
      op: subtract
      by:
        input: dealt
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-down
    weight: 1
---
Attack {attack} − guard {guard} = {dealt} damage. The captain has {captain} left.