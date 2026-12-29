---
lore: 2
kind: type
id: type-response
name: Response
attributes:
  - key: status
    name: Status
    type: integer
    required: true
    min: 100
    max: 599
  - key: title
    name: Title
    type: text
  - key: headers
    name: Headers
    type: text
  - key: fields
    name: Fields
    type: list
    items: type-body-field
  - key: example
    name: Example
    type: text
---
