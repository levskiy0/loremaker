---
lore: 2
kind: type
id: type-request
name: Request body
attributes:
  - key: contentType
    name: Content type
    type: text
    default: application/json
  - key: fields
    name: Fields
    type: list
    items: type-body-field
  - key: example
    name: Example
    type: text
---
