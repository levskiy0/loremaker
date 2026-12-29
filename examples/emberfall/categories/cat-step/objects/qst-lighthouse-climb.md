---
lore: 2
kind: entity
id: qst-lighthouse-climb
name: How do you go up?
category: cat-step
parent: qst-lighthouse
order: 1
step:
  type: choice
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-footprints
    weight: 1
    outcome: lantern
    label: Follow the footprints with the lantern
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-fall
    weight: 1
    outcome: stairs
    label: Run up the broken stairs
---
The stairs are missing every third step. Wet footprints shine on the wall.