---
lore: 2
kind: entity
id: stage-build
name: Build and test
category: cat-stage
parent: pipe-release
order: 1
attributes:
  runner: Linux runner
  minutes: 6
  gate: automatic
  command: npm ci && npm test && npm run build
relations:
  - id: edge-28
    type: rel-next
    target:
      project: project-ferry
      id: stage-test
    weight: 2
    attributes:
      when: Green
---
