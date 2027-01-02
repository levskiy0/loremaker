---
lore: 2
kind: entity
id: qst-captain-hurt
name: He strikes back
category: cat-step
parent: qst-captain
order: 7
step:
  type: step
  changes:
    - key: taken
      op: set
      by:
        input: blow
    - key: taken
      op: subtract
      by:
        input: block
    - key: health
      op: subtract
      by:
        input: taken
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-standing
    weight: 1
---
Blow {blow} − block {block} = {taken} damage. You have {health} left.