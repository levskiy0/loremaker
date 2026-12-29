---
lore: 2
kind: type
id: type-parameter
name: Parameter
attributes:
  - key: name
    name: Name
    type: text
    required: true
  - key: in
    name: In
    type: enum
    options:
      - key: path
        name: Path
      - key: query
        name: Query
      - key: header
        name: Header
      - key: cookie
        name: Cookie
    default: query
  - key: type
    name: Type
    type: text
    default: string
  - key: required
    name: Required
    type: boolean
    default: false
  - key: description
    name: Description
    type: text
---
