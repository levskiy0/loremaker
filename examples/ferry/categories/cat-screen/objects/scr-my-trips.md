---
lore: 2
kind: entity
id: scr-my-trips
name: My trips
category: cat-screen
description: Shows one booking and lets the passenger cancel it before boarding.
attributes:
  route: /trips/:id
relations:
  - id: edge-3
    type: rel-calls
    target:
      project: project-ferry
      id: api-read-booking
    weight: 2
    attributes:
      why: Trip details
  - id: edge-4
    type: rel-calls
    target:
      project: project-ferry
      id: api-cancel-booking
    weight: 2
    attributes:
      why: Cancel button
---
