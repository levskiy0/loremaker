---
lore: 2
kind: entity
id: stage-rollback
name: Roll back
category: cat-stage
parent: pipe-release
order: 6
attributes:
  runner: Deploy runner
  minutes: 2
  gate: on-failure
  command: deploy production $PREVIOUS
---
