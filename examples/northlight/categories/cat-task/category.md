---
lore: 2
kind: category
id: cat-task
name: Work
color: "#77c8ef"
symbol: list-checks
attributes:
  - key: owner
    name: Owner
    type: reference
    target: cat-person
  - key: stage
    name: Stage
    type: enum
    options:
      - key: next
        name: Next
      - key: doing
        name: Doing
      - key: review
        name: Review
      - key: done
        name: Done
    default: next
  - key: starts
    name: Starts
    type: date
  - key: ends
    name: Ends
    type: date
presentation:
  kind: profile
  status: stage
  facts:
    - owner
    - starts
    - ends
---
