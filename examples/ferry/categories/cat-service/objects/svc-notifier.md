---
lore: 2
kind: entity
id: svc-notifier
name: Notifier
category: cat-service
description: Sends tickets and delay notices by email. Losing it never blocks a booking.
attributes:
  runtime: Node.js 22
  owner: Growth team
  repository: ferry/notifier
  replicas: 1
  state: beta
relations:
  - id: edge-11
    type: rel-reads
    target:
      project: project-ferry
      id: tbl-passengers
    weight: 2
    attributes: {}
  - id: edge-12
    type: rel-runs-on
    target:
      project: project-ferry
      id: inf-cluster
    weight: 2
    attributes: {}
---
