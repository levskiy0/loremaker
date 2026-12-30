---
lore: 2
kind: entity
id: api-read-booking
name: Get booking
category: cat-endpoint
description: Looks up the booking and its current seat.
parent: svc-booking
order: 3
attributes:
  method: GET
  path: /bookings/{bookingId}
  auth: Bearer · bookings:read
  parameters:
    - name: bookingId
      in: path
      type: string
      required: true
      description: Booking number returned by POST /bookings
  responses:
    - status: 200
      title: OK
      fields:
        - name: bookingId
          type: string
          required: true
          description: Booking number
        - name: sailingId
          type: string
          required: true
          description: Sailing the seat belongs to
        - name: seat
          type: string
          required: true
          description: Deck row and letter
        - name: status
          type: '"confirmed" | "cancelled"'
          required: true
          description: Current state
        - name: total
          type: Money
          required: true
          description: Amount charged
      example: |-
        {
          "bookingId": "bk_204",
          "sailingId": "sl_82",
          "seat": "12A",
          "status": "confirmed",
          "total": {
            "amount": "42.50",
            "currency": "EUR"
          }
        }
    - status: 401
      title: Unauthorized
      fields:
        - name: code
          type: string
          required: true
          description: Stable machine-readable code
        - name: message
          type: string
          required: true
          description: Text safe to show to the passenger
      example: |-
        {
          "code": "UNAUTHORIZED",
          "message": "Provide a valid access token."
        }
    - status: 404
      title: Not found
      fields:
        - name: code
          type: string
          required: true
          description: Stable machine-readable code
        - name: message
          type: string
          required: true
          description: Text safe to show to the passenger
      example: |-
        {
          "code": "BOOKING_NOT_FOUND",
          "message": "No booking matches bk_204."
        }
relations:
  - id: edge-18
    type: rel-reads
    target:
      project: project-ferry
      id: col-bookings-id
    weight: 2
    attributes: {}
---
