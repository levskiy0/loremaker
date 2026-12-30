---
lore: 2
kind: entity
id: qst-deep-together
name: Mira speaks first
category: cat-step
parent: qst-deep
order: 2
step:
  type: step
  speaker:
    project: project-emberfall
    id: npc-mira
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-deep-warden
    weight: 1
---
You could have asked me. All these years, and you could have asked.