---
lore: 2
kind: entity
id: api-availability
name: Check availability
category: cat-endpoint
description: Lists open seats on a sailing. Availability can change before checkout.
parent: svc-booking
order: 1
attributes:
  method: GET
  path: /sailings/{sailingId}/availability
  auth: Bearer · bookings:read
  parameters:
    - name: sailingId
      in: path
      type: string
      required: true
      description: Sailing identifier, for example sl_82
    - name: deck
      in: query
      type: integer
      required: false
      description: Limit the answer to one deck
  responses:
    - status: 200
      title: OK
      fields:
        - name: sailingId
          type: string
          required: true
          description: Same as the path
        - name: available
          type: integer
          required: true
          description: Free seats
        - name: seats
          type: string[]
          required: true
          description: Seat numbers
      example: |-
        {
          "sailingId": "sl_82",
          "available": 2,
          "seats": [
            "12A",
            "12B"
          ]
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
          "code": "SAILING_NOT_FOUND",
          "message": "No sailing matches sl_82."
        }
relations:
  - id: edge-13
    type: rel-calls
    target:
      project: project-ferry
      id: svc-capacity
    weight: 2
    attributes:
      why: Free seats
  - id: edge-14
    type: rel-reads
    target:
      project: project-ferry
      id: col-sailings-id
    weight: 2
    attributes: {}
---
