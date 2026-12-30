---
lore: 2
kind: entity
id: api-health
name: Health check
category: cat-endpoint
description: Used by the load balancer. The response format is not documented yet.
parent: svc-booking
order: 5
attributes:
  method: GET
  path: /healthz
  parameters: []
  responses:
    - status: 200
      title: OK
---
