---
lore: 2
kind: category
id: cat-pipeline
name: Pipelines
color: "#f2938c"
shape: hexagon
symbol: workflow
allowedChildren:
  - cat-stage
attributes:
  - key: trigger
    name: Trigger
    type: text
presentation:
  kind: process
  rows: cat-stage
  noun: stage
  owner: runner
  time: minutes
  state: gate
  next: rel-next
---
