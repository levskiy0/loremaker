---
lore: 2
kind: entity
id: api-create-booking
name: Create booking
category: cat-endpoint
description: Reserves one seat for the signed-in passenger and charges the card. Reuse the same key when retrying an identical request.
parent: svc-booking
order: 2
attributes:
  method: POST
  path: /bookings
  auth: Bearer · bookings:write
  parameters:
    - name: Idempotency-Key
      in: header
      type: uuid
      required: true
      description: One key per attempt. Repeat it to get the first result
  request:
    contentType: application/json
    fields:
      - name: sailingId
        type: string
        required: true
        description: Sailing to book
      - name: seat
        type: string
        required: true
        description: Seat from the availability response
      - name: paymentToken
        type: string
        required: true
        description: One-time token from the payment form
    example: |-
      {
        "sailingId": "sl_82",
        "seat": "12A",
        "paymentToken": "tok_demo"
      }
  responses:
    - status: 201
      title: Created
      headers: "Location: /bookings/bk_204"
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
    - status: 400
      title: Bad request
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
          "code": "MISSING_FIELD",
          "message": "seat is required."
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
    - status: 409
      title: Conflict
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
          "code": "SEAT_TAKEN",
          "message": "Seat 12A is no longer available. Choose another seat."
        }
relations:
  - id: edge-15
    type: rel-calls
    target:
      project: project-ferry
      id: svc-capacity
    weight: 3
    attributes:
      why: Recheck the seat
  - id: edge-16
    type: rel-writes
    target:
      project: project-ferry
      id: col-bookings-passenger-id
    weight: 2
    attributes: {}
  - id: edge-17
    type: rel-writes
    target:
      project: project-ferry
      id: col-bookings-seat-id
    weight: 2
    attributes: {}
---
