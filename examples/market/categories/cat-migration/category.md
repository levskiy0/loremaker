---
lore: 2
kind: category
id: cat-migration
name: Migrations
color: "#f2938c"
shape: square
symbol: git-branch
attributes:
  - key: state
    name: State
    type: enum
    options:
      - key: planned
        name: Planned
      - key: testing
        name: Testing
      - key: applied
        name: Applied
    default: planned
  - key: starts
    name: Starts
    type: date
  - key: ends
    name: Ends
    type: date
  - key: risk
    name: Risk
    type: text
  - key: script
    name: SQL file
    type: file
presentation:
  kind: profile
  subtitle: risk
  status: state
  facts:
    - starts
    - ends
---
