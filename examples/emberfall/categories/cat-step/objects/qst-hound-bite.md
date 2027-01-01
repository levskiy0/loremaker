---
lore: 2
kind: entity
id: qst-hound-bite
name: The hound bites
category: cat-step
parent: qst-hound
order: 3
step:
  type: step
  changes:
    - key: life
      op: subtract
      by:
        value: 2
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-hound-fallen
    weight: 1
---
Cold teeth, and sea water in the wound.