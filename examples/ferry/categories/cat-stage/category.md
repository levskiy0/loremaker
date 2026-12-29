---
lore: 2
kind: category
id: cat-stage
name: Stages
color: "#f5b0a9"
symbol: bolt
attributes:
  - key: runner
    name: Runner
    type: text
  - key: minutes
    name: Time
    type: integer
    unit: min
    min: 0
  - key: gate
    name: Gate
    type: enum
    options:
      - key: automatic
        name: Automatic
      - key: approval
        name: Approval
      - key: on-failure
        name: On failure
    default: automatic
  - key: command
    name: Command
    type: text
---
