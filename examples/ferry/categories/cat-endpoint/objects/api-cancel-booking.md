---
lore: 2
kind: entity
id: api-cancel-booking
name: Cancel booking
category: cat-endpoint
description: Releases the seat before boarding. Repeating a successful cancellation returns 204 again.
parent: svc-booking
order: 4
attributes:
  method: DELETE
  path: /bookings/{bookingId}
  auth: Bearer · bookings:write
  parameters:
    - name: bookingId
      in: path
      type: string
      required: true
      description: Booking to cancel
  responses:
    - status: 204
      title: No content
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
          "code": "BOARDING_STARTED",
          "message": "Cancellation closed when boarding began."
        }
relations:
  - id: edge-19
    type: rel-writes
    target:
      project: project-ferry
      id: col-bookings-status
    weight: 2
    attributes: {}
---
