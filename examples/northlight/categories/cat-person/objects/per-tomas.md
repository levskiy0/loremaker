---
lore: 2
kind: entity
id: per-tomas
name: Tomas Novak
category: cat-person
order: 3
attributes:
  position:
    project: project-northlight
    id: pos-developer
  manager:
    project: project-northlight
    id: per-vera
  started: 2023-09-04
  days: 9
relations:
  - id: edge-6
    type: rel-holds
    target:
      project: project-northlight
      id: pos-developer
    weight: 2
    attributes: {}
  - id: edge-7
    type: rel-reports
    target:
      project: project-northlight
      id: per-vera
    weight: 2
    attributes: {}
---
