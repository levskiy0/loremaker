---
lore: 2
kind: entity
id: inf-balancer
name: Load balancer
category: cat-infrastructure
parent: inf-region
order: 1
attributes:
  product: HTTPS balancer
  region: eu-north
  size: 1 address
relations:
  - id: edge-26
    type: rel-routes
    target:
      project: project-ferry
      id: svc-booking
    weight: 3
    attributes: {}
---
