---
lore: 2
kind: entity
id: per-vera
name: Vera Lind
category: cat-person
order: 0
attributes:
  position:
    project: project-northlight
    id: pos-director
  started: 2021-03-01
  days: 18
relations:
  - id: edge-1
    type: rel-holds
    target:
      project: project-northlight
      id: pos-director
    weight: 2
    attributes: {}
---
