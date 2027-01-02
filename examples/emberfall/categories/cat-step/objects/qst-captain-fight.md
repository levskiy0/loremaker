---
lore: 2
kind: entity
id: qst-captain-fight
name: Your move
category: cat-step
parent: qst-captain
order: 4
step:
  type: choice
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-hit
    weight: 1
    outcome: strike
    label: "Strike: attack 6, block 1"
    changes:
      - key: attack
        op: set
        by:
          value: 6
      - key: block
        op: set
        by:
          value: 1
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-hit
    weight: 1
    outcome: hard
    label: "Strike hard: attack 10, his blow +2"
    changes:
      - key: attack
        op: set
        by:
          value: 10
      - key: block
        op: set
        by:
          value: 0
      - key: blow
        op: add
        by:
          value: 2
  - id: then-3
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-hit
    weight: 1
    outcome: block
    label: "Block: attack 2, block 6"
    changes:
      - key: attack
        op: set
        by:
          value: 2
      - key: block
        op: set
        by:
          value: 6
  - id: then-4
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-hit
    weight: 1
    outcome: drink
    label: "Drink a flask: health +8, block 1"
    when:
      op: gt
      left:
        input: flasks
      right:
        value: 0
    changes:
      - key: flasks
        op: subtract
        by:
          value: 1
      - key: health
        op: add
        by:
          value: 8
      - key: attack
        op: set
        by:
          value: 0
      - key: block
        op: set
        by:
          value: 1
---
Your health: {health}. The captain: {captain}. His blow is {blow}, his guard is {guard}.