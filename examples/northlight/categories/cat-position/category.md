---
lore: 2
kind: category
id: cat-position
name: Staffing table
color: "#c9a5f2"
shape: square
symbol: briefcase-business
attributes:
  - key: department
    name: Department
    type: enum
    options:
      - key: management
        name: Management
      - key: finance
        name: Finance
      - key: studio
        name: Studio
      - key: office
        name: Office
  - key: salary
    name: Monthly salary
    type: decimal
    precision: 2
    unit: EUR
    min: "0"
  - key: since
    name: Approved
    type: date
  - key: duties
    name: Duties
    type: text
presentation:
  kind: profile
  subtitle: department
  facts:
    - salary
    - since
---
