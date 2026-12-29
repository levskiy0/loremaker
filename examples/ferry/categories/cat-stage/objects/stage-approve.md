---
lore: 2
kind: entity
id: stage-approve
name: Approve release
category: cat-stage
parent: pipe-release
order: 4
attributes:
  runner: On-call engineer
  minutes: 5
  gate: approval
relations:
  - id: edge-31
    type: rel-next
    target:
      project: project-ferry
      id: stage-production
    weight: 2
    attributes:
      when: Approved
---
