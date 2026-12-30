---
lore: 2
kind: entity
id: qst-deep-warden
name: The lens is on the table
category: cat-step
parent: qst-deep
order: 4
step:
  type: choice
  speaker:
    project: project-emberfall
    id: npc-warden
relations:
  - id: then-1
    type: rel-then
    target:
      project: project-emberfall
      id: qst-deep-home
    weight: 1
    outcome: talk
    label: Ask him to come home
    when:
      op: gte
      left:
        field:
          ref: subject
          path: trust
      right:
        value: 3
  - id: then-2
    type: rel-then
    target:
      project: project-emberfall
      id: qst-deep-taken
    weight: 1
    outcome: take
    label: Take the lens
  - id: then-3
    type: rel-then
    target:
      project: project-emberfall
      id: qst-deep-left
    weight: 1
    outcome: leave
    label: Leave it with him
---
Take it. I will not stop you.