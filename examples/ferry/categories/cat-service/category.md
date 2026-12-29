---
lore: 2
kind: category
id: cat-service
name: Services
color: "#96aaff"
shape: hexagon
symbol: server
attributes:
  - key: runtime
    name: Runtime
    type: text
  - key: owner
    name: Owner
    type: text
  - key: repository
    name: Repository
    type: text
  - key: replicas
    name: Replicas
    type: integer
    min: 0
  - key: state
    name: State
    type: enum
    options:
      - key: live
        name: Live
      - key: beta
        name: Beta
      - key: planned
        name: Planned
      - key: retired
        name: Retired
    default: live
presentation:
  kind: profile
  subtitle: runtime
  status: state
  facts:
    - owner
    - replicas
    - repository
---
