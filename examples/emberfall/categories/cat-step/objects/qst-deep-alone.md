---
lore: 2
kind: entity
id: qst-deep-alone
name: The Warden waits
category: cat-step
parent: qst-deep
order: 3
step:
  type: step
  speaker:
    project: project-emberfall
    id: npc-warden
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-deep-warden
    weight: 1
---
She sent a courier. Of course she did.