---
lore: 2
kind: entity
id: qst-captain-start
name: He climbs aboard
category: cat-step
parent: qst-captain
order: 0
step:
  type: start
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-captain-heavy
    weight: 1
---
Water runs out of his sleeves. “One of us stays with the ship.”