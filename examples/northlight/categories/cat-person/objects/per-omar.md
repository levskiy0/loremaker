---
lore: 2
kind: entity
id: per-omar
name: Omar Reyes
category: cat-person
order: 1
attributes:
  position:
    project: project-northlight
    id: pos-accountant
  manager:
    project: project-northlight
    id: per-vera
  started: 2022-06-13
  days: 12
relations:
  - id: edge-2
    type: rel-holds
    target:
      project: project-northlight
      id: pos-accountant
    weight: 2
    attributes: {}
  - id: edge-3
    type: rel-reports
    target:
      project: project-northlight
      id: per-vera
    weight: 2
    attributes: {}
---
