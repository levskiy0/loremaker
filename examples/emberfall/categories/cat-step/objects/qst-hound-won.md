---
lore: 2
kind: entity
id: qst-hound-won
name: Quiet under the pier
category: cat-step
parent: qst-hound
order: 5
step:
  type: end
  result: won
  changes:
    - key: score
      op: add
      by:
        input: life
---
The hound slides back into the water. You kept {Your life} life. Score: {Score}.