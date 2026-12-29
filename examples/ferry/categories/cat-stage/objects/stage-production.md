---
lore: 2
kind: entity
id: stage-production
name: Deploy to production
category: cat-stage
parent: pipe-release
order: 5
attributes:
  runner: Deploy runner
  minutes: 4
  gate: automatic
  command: deploy production $SHA --canary 1
relations:
  - id: edge-32
    type: rel-next
    target:
      project: project-ferry
      id: stage-rollback
    weight: 2
    attributes:
      when: Smoke test fails
---
