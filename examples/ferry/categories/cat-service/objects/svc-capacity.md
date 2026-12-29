---
lore: 2
kind: entity
id: svc-capacity
name: Capacity
category: cat-service
attributes:
  runtime: Go 1.24
  owner: Core team
  repository: ferry/capacity
  replicas: 2
relations:
  - id: edge-9
    type: rel-reads
    target:
      project: project-ferry
      id: tbl-seats
    weight: 3
    attributes: {}
  - id: edge-10
    type: rel-runs-on
    target:
      project: project-ferry
      id: inf-cluster
    weight: 1
    attributes: {}
---
Answers one question: is this seat free on this sailing right now?