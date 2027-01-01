---
lore: 2
kind: entity
id: qst-hound
name: The hound under the pier
category: cat-process
order: 3
attributes:
  summary: Keep the long pier safe for one night
  coins: 25
  xp: 60
scenario:
  inputs: []
  variables:
    - key: life
      name: Your life
      type: integer
      value: 6
      min: 0
      max: 6
    - key: hound
      name: Hound life
      type: integer
      value: 12
      min: 0
      max: 12
    - key: charge
      name: Lantern charge
      type: integer
      value: 2
      min: 0
      max: 2
    - key: score
      name: Score
      type: integer
      value: 0
  outputs: []
relations:
  - id: edge-17
    type: rel-appears
    target:
      project: project-emberfall
      id: loc-pier
    weight: 3
    attributes: {}
---
A short fight that counts: two lives, the charge of the lantern and a score. Open **Values** to change where they start, and an answer to change what it costs.