---
lore: 2
kind: entity
id: stage-staging
name: Deploy to staging
category: cat-stage
parent: pipe-release
order: 3
attributes:
  runner: Deploy runner
  minutes: 4
  gate: automatic
  command: deploy staging $SHA
relations:
  - id: edge-30
    type: rel-next
    target:
      project: project-ferry
      id: stage-approve
    weight: 2
    attributes:
      when: Healthy for 2 minutes
---
