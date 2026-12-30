---
lore: 2
kind: entity
id: hero-ash
name: Ash
category: cat-hero
description: Ash carries parcels nobody else wants to carry. The player.
mark: star
attributes:
  role: Courier
  height: 172
  wants: To pay for the ship
  home:
    project: project-emberfall
    id: loc-port
  level: 2
  trust: 1
relations:
  - id: edge-4
    type: rel-lives
    target:
      project: project-emberfall
      id: loc-port
    weight: 2
    attributes: {}
  - id: edge-5
    type: rel-knows
    target:
      project: project-emberfall
      id: npc-mira
    weight: 3
    attributes:
      how: Apprentice
  - id: edge-6
    type: rel-carries
    target:
      project: project-emberfall
      id: itm-lantern
    weight: 2
    attributes: {}
---
Ash never lies to Mira, even when a lie would be kinder. Dialogue should keep that rule.

<!-- document: Voice -->

Short sentences. Ash answers a question with a question when money is involved.

- "Parcels don't ask. Neither do I."
- "The sea is cheaper than the road. Usually."

<!-- document: Open questions -->

- [ ] Who taught Ash to sail?
- [x] Does Ash keep the lens at the end? Only on the bright path.