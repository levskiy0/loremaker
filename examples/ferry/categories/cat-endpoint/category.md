---
lore: 2
kind: category
id: cat-endpoint
name: API methods
color: "#7bc5f6"
shape: square
symbol: braces
attributes:
  - key: method
    name: Method
    type: enum
    options:
      - key: GET
        name: GET
      - key: POST
        name: POST
      - key: PUT
        name: PUT
      - key: PATCH
        name: PATCH
      - key: DELETE
        name: DELETE
      - key: HEAD
        name: HEAD
      - key: OPTIONS
        name: OPTIONS
    default: GET
  - key: path
    name: Path
    type: text
  - key: auth
    name: Authorization
    type: text
  - key: parameters
    name: Parameters
    type: list
    items: type-parameter
  - key: request
    name: Request body
    type: type-request
  - key: responses
    name: Responses
    type: list
    items: type-response
presentation:
  kind: endpoint
  method: method
  path: path
  auth: auth
  parameters: parameters
  request: request
  responses: responses
---
