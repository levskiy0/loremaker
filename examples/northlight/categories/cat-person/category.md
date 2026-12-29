---
lore: 2
kind: category
id: cat-person
name: People
color: "#96aaff"
symbol: users
attributes:
  - key: position
    name: Position
    type: reference
    target: cat-position
    required: true
  - key: manager
    name: Reports to
    type: reference
    target: cat-person
  - key: started
    name: Started
    type: date
  - key: days
    name: Holiday left
    type: integer
    unit: days
    min: 0
  - key: photo
    name: Photo
    type: image
presentation:
  kind: profile
  subtitle: position
  facts:
    - manager
    - started
    - days
---
