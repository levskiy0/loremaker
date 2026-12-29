---
lore: 2
kind: entity
id: per-elif
name: Elif Kaya
category: cat-person
order: 4
attributes:
  position:
    project: project-northlight
    id: pos-manager
  manager:
    project: project-northlight
    id: per-omar
  started: 2024-02-19
  days: 15
relations:
  - id: edge-8
    type: rel-holds
    target:
      project: project-northlight
      id: pos-manager
    weight: 2
    attributes: {}
  - id: edge-9
    type: rel-reports
    target:
      project: project-northlight
      id: per-omar
    weight: 2
    attributes: {}
---
