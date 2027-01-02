---
lore: 2
kind: entity
id: qst-captain
name: The drowned captain
category: cat-process
description: "A boss fight in a ring: he shows a move, you answer, both blows are counted, and the next round begins until somebody has no health left."
order: 4
mark: swords
attributes:
  summary: Win a duel on a wreck that the tide is taking
  coins: 90
  xp: 200
scenario:
  inputs: []
  variables:
    - key: health
      name: Your health
      type: integer
      value: 20
      min: 0
      max: 20
    - key: captain
      name: Captain’s health
      type: integer
      value: 30
      min: 0
      max: 30
    - key: flasks
      name: Flasks
      type: integer
      value: 2
      min: 0
      max: 2
    - key: blow
      name: His blow
      type: integer
      min: 0
    - key: guard
      name: His guard
      type: integer
      min: 0
    - key: attack
      name: Your attack
      type: integer
      min: 0
    - key: block
      name: Your block
      type: integer
      min: 0
    - key: dealt
      name: Damage dealt
      type: integer
      min: 0
    - key: taken
      name: Damage taken
      type: integer
      min: 0
    - key: move
      name: His next move
      type: integer
      min: 0
  outputs: []
relations:
  - id: edge-18
    type: rel-appears
    target:
      project: project-emberfall
      id: loc-coast
    weight: 3
    attributes: {}
---
## How a round is counted

- Your attack − his guard = damage dealt
- His blow − your block = damage taken
- Less than zero counts as zero

He repeats three moves: the anchor, the sabre, the hatch. Blind strikes lose. Block the anchor, strike hard at the sabre, and drink behind the hatch.