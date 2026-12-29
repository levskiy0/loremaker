---
lore: 2
kind: entity
id: stage-test
name: Contract test
category: cat-stage
parent: pipe-release
order: 2
attributes:
  runner: Linux runner
  minutes: 3
  gate: automatic
  command: npm run test:contract
relations:
  - id: edge-29
    type: rel-next
    target:
      project: project-ferry
      id: stage-staging
    weight: 2
    attributes:
      when: Contract matches
---
