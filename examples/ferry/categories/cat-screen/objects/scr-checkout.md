---
lore: 2
kind: entity
id: scr-checkout
name: Checkout
category: cat-screen
attributes:
  route: /checkout
relations:
  - id: edge-1
    type: rel-calls
    target:
      project: project-ferry
      id: api-create-booking
    weight: 3
    attributes:
      why: Pay and reserve
  - id: edge-2
    type: rel-calls
    target:
      project: project-ferry
      id: api-availability
    weight: 2
    attributes:
      why: Seat map
---
The passenger picks a seat and presses **Pay and reserve**. A `409` keeps the form filled and reloads the seat map.