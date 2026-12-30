---
lore: 2
kind: entity
id: rule-price
name: The price is copied at checkout
category: cat-rule
description: Old orders keep the price the customer saw.
attributes:
  kind: convention
  expression: order_items.unit_cents = products.price_cents
relations:
  - id: edge-12
    type: rel-guards
    target:
      project: project-market
      id: col-order-items-unit-cents
    weight: 2
    attributes: {}
---
