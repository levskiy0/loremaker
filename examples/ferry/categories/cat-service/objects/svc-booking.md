---
lore: 2
kind: entity
id: svc-booking
name: Booking API
category: cat-service
attributes:
  runtime: Node.js 22
  owner: Core team
  repository: ferry/booking-api
  replicas: 3
relations:
  - id: edge-5
    type: rel-calls
    target:
      project: project-ferry
      id: svc-capacity
    weight: 3
    attributes:
      why: Recheck the seat
  - id: edge-6
    type: rel-calls
    target:
      project: project-ferry
      id: svc-notifier
    weight: 2
    attributes:
      why: Send the ticket
  - id: edge-7
    type: rel-writes
    target:
      project: project-ferry
      id: tbl-bookings
    weight: 3
    attributes: {}
  - id: edge-8
    type: rel-runs-on
    target:
      project: project-ferry
      id: inf-cluster
    weight: 2
    attributes: {}
---
Checks availability, reserves a seat and manages a passenger's booking.

## Boundaries

The API owns bookings. It never edits sailings, which come from the timetable import. Payment data stays with the provider: only the payment reference is stored.

## Failure behaviour

A timeout from Capacity returns `503`. A repeated `Idempotency-Key` returns the first result instead of charging twice.