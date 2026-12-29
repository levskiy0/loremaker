---
lore: 2
kind: entity
id: per-june
name: June Park
category: cat-person
order: 2
attributes:
  position:
    project: project-northlight
    id: pos-designer
  manager:
    project: project-northlight
    id: per-vera
  started: 2023-01-09
  days: 21
relations:
  - id: edge-4
    type: rel-holds
    target:
      project: project-northlight
      id: pos-designer
    weight: 2
    attributes: {}
  - id: edge-5
    type: rel-reports
    target:
      project: project-northlight
      id: per-vera
    weight: 2
    attributes: {}
---
