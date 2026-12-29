---
lore: 2
kind: category
id: cat-infrastructure
name: Infrastructure
color: "#e9b872"
shape: diamond
symbol: cloud
attributes:
  - key: product
    name: Product
    type: text
  - key: region
    name: Region
    type: text
  - key: size
    name: Size
    type: text
presentation:
  kind: profile
  subtitle: product
  facts:
    - region
    - size
---
