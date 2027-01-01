---
lore: 2
kind: entity
id: qst-hound-round
name: The hound circles you
category: cat-step
parent: qst-hound
order: 1
step:
  type: choice
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-hound-dead
    weight: 1
    outcome: flash
    label: Flash the lantern
    when:
      op: gt
      left:
        input: charge
      right:
        value: 0
    changes:
      - key: charge
        op: subtract
        by:
          value: 1
      - key: hound
        op: subtract
        by:
          value: 5
      - key: score
        op: add
        by:
          value: 2
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-hound-dead
    weight: 1
    outcome: strike
    label: Strike with the blade
    changes:
      - key: hound
        op: subtract
        by:
          value: 3
      - key: score
        op: add
        by:
          value: 1
  - id: then-3
    type: rel-then
    target:
      project: project-emberfall
      id: qst-hound-dead
    weight: 1
    outcome: rest
    label: Step back and breathe
    changes:
      - key: life
        op: add
        by:
          value: 3
---
Your life: {Your life}. Flashes left: {Lantern charge}. The hound still has {Hound life}.