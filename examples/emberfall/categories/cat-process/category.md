---
lore: 2
kind: category
id: cat-process
name: Quests
role: scenario
color: "#7f9bff"
symbol: workflow
allowedChildren:
  - cat-step
attributes:
  - key: summary
    name: Summary
    type: text
  - key: coins
    name: Coins
    type: integer
    min: 0
  - key: xp
    name: Experience
    type: integer
    min: 0
presentation:
  kind: profile
  subtitle: summary
  facts:
    - coins
    - xp
---
