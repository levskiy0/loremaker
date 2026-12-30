---
lore: 2
kind: entity
id: svc-booking
name: Booking API
category: cat-service
description: Checks availability, reserves a seat and manages a passenger's booking.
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
## Boundaries

The API owns bookings. It never edits sailings, which come from the timetable import. Payment data stays with the provider: only the payment reference is stored.

## Failure behaviour

A timeout from Capacity returns `503`. A repeated `Idempotency-Key` returns the first result instead of charging twice.

<!-- document: Runbook -->

1. Look at the error rate of **Create booking** first. Everything else follows it.
2. If Capacity does not answer, bookings stop by design. Restart Capacity, not this service.
3. Roll back with the last stage of the release pipeline.

<!-- document: Decision: seats are checked twice -->

The screen shows seats that may be a minute old. The API asks Capacity again before it takes a booking, so two people never pay for the same seat.