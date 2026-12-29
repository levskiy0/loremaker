---
lore: 2
kind: template
id: shop
name: Shop policies
parameters:
  - {key: euWindow, name: EU return window in days, type: integer, default: 14}
  - {key: usWindow, name: US return window in days, type: integer, default: 30}
documents:
  - kind: category
    id: policy
    name: Return policy
    attributes:
      - {key: region, name: Region, type: enum, required: true, options: [EU, US]}
      - {key: windowDays, name: Return window, type: integer, unit: day, min: 0, required: true}
      - {key: effective, name: Effective from, type: date}
  - kind: category
    id: product
    name: Product
    attributes:
      - {key: sku, name: SKU, type: text, required: true, unique: true}
  - kind: relation
    id: returned-under
    name: Returned under
    source: '@product'
    target: '@policy'
samples:
  - kind: entity
    id: returns-eu
    category: '@policy'
    name: EU returns
    attributes: {region: EU, windowDays: {$param: euWindow}, effective: '2026-01-01'}
    body: Unused goods can be returned within the window after delivery.
  - kind: entity
    id: returns-us
    category: '@policy'
    name: US returns
    attributes: {region: US, windowDays: {$param: usWindow}, effective: '2026-01-01'}
    body: Unused goods can be returned within the window after delivery.
  - kind: entity
    id: product-a10
    category: '@product'
    name: Travel mug
    attributes: {sku: A-10}
    relations:
      - {id: eu, type: '@returned-under', weight: 3, target: {project: '@project', id: '@returns-eu'}}
      - {id: us, type: '@returned-under', weight: 3, target: {project: '@project', id: '@returns-us'}}
---
Two regional return policies and one product that refers to both.
