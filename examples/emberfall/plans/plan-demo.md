---
lore: 2
kind: plan
id: plan-demo
name: Demo in spring
tasks:
  - id: write-one
    title: Write the first quest
    owner: Ira
    status: done
    due: 2026-02-13
    targets:
      - project: project-emberfall
        id: qst-lighthouse
  - id: draw-port
    title: Draw Port Ember
    owner: Leo
    status: review
    due: 2026-02-20
    targets:
      - project: project-emberfall
        id: loc-port
  - id: write-two
    title: Write the second quest
    owner: Ira
    status: doing
    due: 2026-03-06
    requires:
      - write-one
    targets:
      - project: project-emberfall
        id: qst-deep
  - id: balance
    title: Balance both upgrade trees
    owner: Sam
    status: todo
    due: 2026-03-13
    targets:
      - project: project-emberfall
        id: tree-ash
      - project: project-emberfall
        id: tree-kestrel
  - id: play
    title: Play it from start to end
    owner: Sam
    status: todo
    due: 2026-03-20
    requires:
      - write-two
      - draw-port
      - balance
---
