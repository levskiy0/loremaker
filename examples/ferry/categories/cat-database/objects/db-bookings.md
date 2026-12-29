---
lore: 2
kind: entity
id: db-bookings
name: Bookings DB
category: cat-database
attributes:
  engine: PostgreSQL 17
  host: bookings.internal
relations:
  - id: edge-20
    type: rel-runs-on
    target:
      project: project-ferry
      id: inf-database
    weight: 2
    attributes: {}
---
One schema, five tables. Every table except the timetable import is written only by Booking API.