---
lore: 2
kind: entity
id: qst-lighthouse-mira
name: What do you tell Mira?
category: cat-step
parent: qst-lighthouse
order: 4
step:
  type: choice
  speaker:
    project: project-emberfall
    id: npc-mira
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-truth
    weight: 1
    outcome: truth
    label: The truth. Her partner did it
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-lighthouse-hide
    weight: 1
    outcome: hide
    label: Only that the lens is gone
---
Well? What is up there? I already have my coat on.