---
lore: 2
kind: template
id: game
name: Game world
requires:
  - scenarios
  - progression
documents:
  - kind: category
    id: cat-place
    name: Places
    color: "#e9b872"
    shape: hexagon
    symbol: map
    attributes:
      - key: danger
        name: Danger
        type: enum
        options:
          - key: safe
            name: Safe
          - key: risky
            name: Risky
          - key: deadly
            name: Deadly
        default: safe
      - key: mood
        name: Mood
        type: text
      - key: art
        name: Concept art
        type: image
    presentation:
      kind: profile
      subtitle: mood
      status: danger
      facts: []
  - kind: category
    id: cat-character
    name: Characters
    color: "#96aaff"
    symbol: users
    attributes:
      - key: role
        name: Role
        type: text
      - key: height
        name: Height
        type: integer
        unit: cm
        min: 0
      - key: wants
        name: Wants
        type: text
      - key: home
        name: Home
        type: reference
        target: "@cat-place"
      - key: portrait
        name: Portrait
        type: image
    presentation:
      kind: profile
      subtitle: role
      facts:
        - home
        - height
  - kind: category
    id: cat-hero
    name: Playable
    parent: "@cat-character"
    color: "#f5c65d"
    symbol: star
    attributes:
      - key: level
        name: Level
        type: integer
        min: 1
        max: 20
        default: 1
      - key: trust
        name: Trust of Port Ember
        type: integer
        min: 0
        max: 10
        default: 0
    presentation:
      kind: profile
      subtitle: role
      facts:
        - level
        - trust
        - home
  - kind: category
    id: cat-material
    name: Materials
    color: "#a9b4c4"
    symbol: gem
    attributes:
      - key: rarity
        name: Rarity
        type: enum
        options:
          - key: common
            name: Common
          - key: rare
            name: Rare
          - key: unique
            name: Unique
        default: common
      - key: found
        name: Found in
        type: reference
        target: "@cat-place"
  - kind: category
    id: cat-item
    name: Items
    color: "#73cdb5"
    shape: square
    symbol: package
    attributes:
      - key: material
        name: Material
        type: reference
        target: "@cat-material"
        open: true
      - key: price
        name: Price
        type: integer
        unit: coins
        min: 0
      - key: effect
        name: Effect
        type: text
    presentation:
      kind: profile
      subtitle: effect
      facts:
        - material
        - price
  - kind: category
    id: cat-ship
    name: Ships
    color: "#77c8ef"
    shape: hexagon
    symbol: ship
    attributes:
      - key: crew
        name: Crew
        type: integer
        min: 0
      - key: speed
        name: Speed
        type: integer
        unit: knots
        min: 0
    presentation:
      kind: profile
      facts:
        - crew
        - speed
  - kind: relation
    id: rel-lives
    name: lives in
    source: "@cat-character"
    target: "@cat-place"
    attributes: []
  - kind: relation
    id: rel-knows
    name: knows
    source: "@cat-character"
    target: "@cat-character"
    attributes:
      - key: how
        name: How
        type: text
  - kind: relation
    id: rel-carries
    name: carries
    source: "@cat-character"
    target: "@cat-item"
    attributes: []
  - kind: relation
    id: rel-road
    name: leads to
    source: "@cat-place"
    target: "@cat-place"
    attributes:
      - key: way
        name: Way
        type: text
  - kind: relation
    id: rel-appears
    name: takes place in
    source: "@cat-process"
    target:
      - "@cat-place"
      - "@cat-character"
    attributes: []
  - kind: category
    id: cat-process
    name: Quests
    role: scenario
    color: "#7f9bff"
    symbol: workflow
    allowedChildren:
      - "@cat-step"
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
  - kind: category
    id: cat-step
    name: Steps
    role: step
    color: "#8f96ab"
    symbol: bolt
    attributes: []
  - kind: relation
    id: rel-then
    name: Then
    role: transition
    source: "@cat-step"
    target: "@cat-step"
  - kind: category
    id: cat-tree
    name: Upgrade trees
    role: tree
    color: "#59c7a7"
    symbol: trending-up
    allowedChildren:
      - "@cat-rank"
  - kind: category
    id: cat-rank
    name: Upgrades
    role: rank
    color: "#e2a55e"
    symbol: sparkles
    attributes:
      - key: sight
        name: Sight
        type: integer
        unit: "%"
      - key: calm
        name: Calm
        type: integer
        unit: "%"
      - key: oil
        name: Oil saved
        type: integer
        unit: "%"
  - kind: relation
    id: rel-needs
    name: Needs
    role: prerequisite
    source: "@cat-rank"
    target: "@cat-rank"
    attributes:
      - key: rank
        name: Rank
        type: integer
        min: 1
        default: 1
samples:
  - kind: entity
    id: loc-port
    name: Port Ember
    category: "@cat-place"
    description: The last harbour that still keeps a fire at night. Everyone here owes somebody a delivery.
    attributes:
      danger: safe
      mood: Warm lamps, cold sea
    relations:
      - id: edge-1
        type: "@rel-road"
        target:
          project: "@project"
          id: "@loc-coast"
        weight: 2
        attributes:
          way: Coast path, one hour
      - id: edge-2
        type: "@rel-road"
        target:
          project: "@project"
          id: "@loc-deep"
        weight: 2
        attributes:
          way: By ship only
  - kind: entity
    id: loc-coast
    name: Cinder Coast
    category: "@cat-place"
    description: A strip of volcanic sand under the lighthouse. Low tide opens a cave with driftglass.
    attributes:
      danger: risky
      mood: Black sand and gulls
    relations:
      - id: edge-3
        type: "@rel-road"
        target:
          project: "@project"
          id: "@loc-lighthouse"
        weight: 2
        attributes:
          way: Broken stairs
  - kind: entity
    id: loc-lighthouse
    name: Old lighthouse
    category: "@cat-place"
    description: Dark since the night the Warden took its lens. The first quest ends here.
    attributes:
      danger: risky
      mood: Silent, smells of oil
  - kind: entity
    id: loc-deep
    name: The Quiet Deep
    category: "@cat-place"
    description: Ships drift here with their lamps still burning. Reachable once the lighthouse shows the way.
    attributes:
      danger: deadly
      mood: No wind, no echo
  - kind: entity
    id: hero-ash
    name: Ash
    category: "@cat-hero"
    description: Ash carries parcels nobody else wants to carry. The player.
    mark: star
    attributes:
      role: Courier
      height: 172
      wants: To pay for the ship
      home:
        project: "@project"
        id: "@loc-port"
      level: 2
      trust: 1
    relations:
      - id: edge-4
        type: "@rel-lives"
        target:
          project: "@project"
          id: "@loc-port"
        weight: 2
        attributes: {}
      - id: edge-5
        type: "@rel-knows"
        target:
          project: "@project"
          id: "@npc-mira"
        weight: 3
        attributes:
          how: Apprentice
      - id: edge-6
        type: "@rel-carries"
        target:
          project: "@project"
          id: "@itm-lantern"
        weight: 2
        attributes: {}
    body: |-
      Ash never lies to Mira, even when a lie would be kinder. Dialogue should keep that rule.

      <!-- document: Voice -->

      Short sentences. Ash answers a question with a question when money is involved.

      - "Parcels don't ask. Neither do I."
      - "The sea is cheaper than the road. Usually."

      <!-- document: Open questions -->

      - [ ] Who taught Ash to sail?
      - [x] Does Ash keep the lens at the end? Only on the bright path.
  - kind: entity
    id: npc-mira
    name: Mira Holt
    category: "@cat-character"
    description: Built the lens of the old lighthouse. Teaches Ash to read light.
    attributes:
      role: Lampwright
      height: 164
      wants: The lighthouse lit again
      home:
        project: "@project"
        id: "@loc-port"
    relations:
      - id: edge-7
        type: "@rel-lives"
        target:
          project: "@project"
          id: "@loc-port"
        weight: 2
        attributes: {}
      - id: edge-8
        type: "@rel-knows"
        target:
          project: "@project"
          id: "@npc-warden"
        weight: 2
        attributes:
          how: Former partner
  - kind: entity
    id: npc-warden
    name: The Warden
    category: "@cat-character"
    description: Not evil. His crew followed the light into the Deep and never came back, so he put the light out.
    mark: skull
    attributes:
      role: Keeper of the Quiet Deep
      height: 198
      wants: Nobody else to follow the light
      home:
        project: "@project"
        id: "@loc-deep"
    relations:
      - id: edge-9
        type: "@rel-lives"
        target:
          project: "@project"
          id: "@loc-deep"
        weight: 2
        attributes: {}
      - id: edge-10
        type: "@rel-carries"
        target:
          project: "@project"
          id: "@itm-lens"
        weight: 3
        attributes: {}
  - kind: entity
    id: npc-tam
    name: Tam
    category: "@cat-character"
    description: Owns the Kestrel and lends it with a long list of rules.
    attributes:
      role: Ferryman
      height: 181
      wants: A quiet season
      home:
        project: "@project"
        id: "@loc-port"
    relations:
      - id: edge-11
        type: "@rel-lives"
        target:
          project: "@project"
          id: "@loc-port"
        weight: 2
        attributes: {}
      - id: edge-12
        type: "@rel-knows"
        target:
          project: "@project"
          id: "@hero-ash"
        weight: 2
        attributes:
          how: Lent the ship
  - kind: entity
    id: mat-driftglass
    name: Driftglass
    category: "@cat-material"
    attributes:
      rarity: rare
      found:
        project: "@project"
        id: "@loc-coast"
    body: Sea-worn volcanic glass. Holds light for a night. Collected at **Cinder Coast** when the tide is low.
  - kind: entity
    id: mat-brass
    name: Brass
    category: "@cat-material"
    description: Salvaged from ship fittings.
    attributes:
      rarity: common
      found:
        project: "@project"
        id: "@loc-port"
  - kind: entity
    id: mat-deepsalt
    name: Deepsalt
    category: "@cat-material"
    description: Only forms where nothing moves. Makes any lamp burn cold and blue.
    attributes:
      rarity: unique
      found:
        project: "@project"
        id: "@loc-deep"
  - kind: entity
    id: itm-lantern
    name: Courier lantern
    category: "@cat-item"
    description: The first tool. Every puzzle in the demo can be solved with it.
    attributes:
      material:
        project: "@project"
        id: "@mat-brass"
      price: 15
      effect: Shows hidden footprints
  - kind: entity
    id: itm-lens
    name: Lighthouse lens
    category: "@cat-item"
    description: The object both quests are about.
    mark: key-round
    attributes:
      material:
        project: "@project"
        id: "@mat-driftglass"
      effect: Lights the way to the Quiet Deep
  - kind: entity
    id: itm-rope
    name: Tarred rope
    category: "@cat-item"
    description: Sold by Tam.
    attributes:
      material: Hemp and tar
      price: 4
      effect: Opens the cliff shortcut
  - kind: entity
    id: ship-kestrel
    name: Kestrel
    category: "@cat-ship"
    attributes:
      crew: 2
      speed: 7
    body: A small two-mast ship with room for one cabin upgrade at a time. See **Kestrel upgrades**.
  - kind: entity
    id: qst-lighthouse
    name: The dark lighthouse
    category: "@cat-process"
    order: 1
    mark: flame
    attributes:
      summary: Find out why the light went out
      coins: 40
      xp: 120
    scenario:
      inputs: []
      variables:
        - key: told
          name: Mira knows
          type: boolean
      outputs:
        - key: told
          name: Mira knows the truth
          type: boolean
    relations:
      - id: edge-13
        type: "@rel-appears"
        target:
          project: "@project"
          id: "@loc-lighthouse"
        weight: 3
        attributes: {}
      - id: edge-14
        type: "@rel-appears"
        target:
          project: "@project"
          id: "@npc-mira"
        weight: 2
        attributes: {}
    body: The first quest. It teaches the lantern and asks one honest question. Whatever you answer returns in **Into the Quiet Deep**.
  - kind: entity
    id: qst-lighthouse-start
    name: Mira asks for help
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 0
    step:
      type: start
      speaker:
        project: "@project"
        id: "@npc-mira"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-climb"
        weight: 1
    body: The lamp was fine. Somebody took the lens. Go and look before the tide does.
  - kind: entity
    id: qst-lighthouse-climb
    name: How do you go up?
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 1
    step:
      type: choice
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-footprints"
        weight: 1
        outcome: lantern
        label: Follow the footprints with the lantern
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-fall"
        weight: 1
        outcome: stairs
        label: Run up the broken stairs
    body: The stairs are missing every third step. Wet footprints shine on the wall.
  - kind: entity
    id: qst-lighthouse-fall
    name: The stairs give way
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 2
    step:
      type: step
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-footprints"
        weight: 1
    body: You lose an hour and a boot. The prints are still there.
  - kind: entity
    id: qst-lighthouse-footprints
    name: A note under the lamp
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 3
    step:
      type: step
      speaker:
        project: "@project"
        id: "@npc-warden"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-mira"
        weight: 1
    body: It called them down. I will not let it call anyone else.
  - kind: entity
    id: qst-lighthouse-mira
    name: What do you tell Mira?
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 4
    step:
      type: choice
      speaker:
        project: "@project"
        id: "@npc-mira"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-truth"
        weight: 1
        outcome: truth
        label: The truth. Her partner did it
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-hide"
        weight: 1
        outcome: hide
        label: Only that the lens is gone
    body: Well? What is up there? I already have my coat on.
  - kind: entity
    id: qst-lighthouse-truth
    name: Mira sits down
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 5
    step:
      type: action
      speaker:
        project: "@project"
        id: "@npc-mira"
      action:
        name: Mira knows
        simulate:
          told: true
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-result"
        weight: 1
    body: Then I owe him a word. Take my key, and next time I come along.
  - kind: entity
    id: qst-lighthouse-hide
    name: Mira nods
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 6
    step:
      type: action
      speaker:
        project: "@project"
        id: "@npc-mira"
      action:
        name: Mira does not know
        simulate:
          told: false
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-result"
        weight: 1
    body: Only gone. Of course. Then go after it alone, if you must.
  - kind: entity
    id: qst-lighthouse-result
    name: Remember the choice
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 7
    step:
      type: output
      outputs:
        told:
          input: told
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-lighthouse-end"
        weight: 1
  - kind: entity
    id: qst-lighthouse-end
    name: The light stays dark
    category: "@cat-step"
    parent: "@qst-lighthouse"
    order: 8
    step:
      type: end
      result: completed
    body: "Reward: 40 coins and 120 experience."
  - kind: entity
    id: qst-deep
    name: Into the Quiet Deep
    category: "@cat-process"
    order: 2
    attributes:
      summary: Bring the lens home, or leave it
      coins: 150
      xp: 400
    scenario:
      inputs:
        - key: told
          name: Mira knows the truth
          type: boolean
          required: true
      variables: []
      outputs: []
      requires:
        op: all
        of:
          - op: eq
            left:
              completed:
                project: "@project"
                id: "@qst-lighthouse"
            right:
              value: true
          - op: gte
            left:
              field:
                ref: subject
                path: level
            right:
              value: 3
    relations:
      - id: edge-15
        type: "@rel-appears"
        target:
          project: "@project"
          id: "@loc-deep"
        weight: 3
        attributes: {}
      - id: edge-16
        type: "@rel-appears"
        target:
          project: "@project"
          id: "@npc-warden"
        weight: 3
        attributes: {}
    body: Opens when **The dark lighthouse** is completed **and** Ash is level 3 or higher. Three endings.
  - kind: entity
    id: qst-deep-start
    name: The Kestrel sails
    category: "@cat-step"
    parent: "@qst-deep"
    order: 0
    step:
      type: start
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-deep-who"
        weight: 1
    body: No wind, and still the ship moves.
  - kind: entity
    id: qst-deep-who
    name: Is Mira on board?
    category: "@cat-step"
    parent: "@qst-deep"
    order: 1
    step:
      type: condition
      when:
        op: eq
        left:
          input: told
        right:
          value: true
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-deep-together"
        weight: 1
        outcome: "true"
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-deep-alone"
        weight: 1
        outcome: "false"
  - kind: entity
    id: qst-deep-together
    name: Mira speaks first
    category: "@cat-step"
    parent: "@qst-deep"
    order: 2
    step:
      type: step
      speaker:
        project: "@project"
        id: "@npc-mira"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-deep-warden"
        weight: 1
    body: You could have asked me. All these years, and you could have asked.
  - kind: entity
    id: qst-deep-alone
    name: The Warden waits
    category: "@cat-step"
    parent: "@qst-deep"
    order: 3
    step:
      type: step
      speaker:
        project: "@project"
        id: "@npc-warden"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-deep-warden"
        weight: 1
    body: She sent a courier. Of course she did.
  - kind: entity
    id: qst-deep-warden
    name: The lens is on the table
    category: "@cat-step"
    parent: "@qst-deep"
    order: 4
    step:
      type: choice
      speaker:
        project: "@project"
        id: "@npc-warden"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-deep-home"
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
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-deep-taken"
        weight: 1
        outcome: take
        label: Take the lens
      - id: then-3
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-deep-left"
        weight: 1
        outcome: leave
        label: Leave it with him
    body: Take it. I will not stop you.
  - kind: entity
    id: qst-deep-home
    name: Two lamps return
    category: "@cat-step"
    parent: "@qst-deep"
    order: 5
    step:
      type: end
      result: together
    body: The lighthouse is lit and the Warden keeps it.
  - kind: entity
    id: qst-deep-taken
    name: The light returns
    category: "@cat-step"
    parent: "@qst-deep"
    order: 6
    step:
      type: end
      result: light
    body: Ships find the harbour again. Some follow the light too far.
  - kind: entity
    id: qst-deep-left
    name: The coast stays dark
    category: "@cat-step"
    parent: "@qst-deep"
    order: 7
    step:
      type: end
      result: dark
    body: Nobody else is lost. Port Ember slowly empties.
  - kind: entity
    id: tree-ash
    name: Ash’s skills
    category: "@cat-tree"
    order: 1
    progression:
      points: 5
      subjectCategory: "@cat-hero"
    body: Personal upgrades. One point per level. A locked skill says what it needs.
  - kind: entity
    id: tree-ash-read
    name: Read the light
    category: "@cat-rank"
    parent: "@tree-ash"
    order: 0
    progression:
      maxRank: 3
      cost: 1
    body: The lantern shows older footprints with each rank.
  - kind: entity
    id: tree-ash-steps
    name: Quiet steps
    category: "@cat-rank"
    parent: "@tree-ash"
    order: 1
    progression:
      maxRank: 2
      cost: 1
    body: Gulls and guards notice you later.
  - kind: entity
    id: tree-ash-climb
    name: Cliff runner
    category: "@cat-rank"
    parent: "@tree-ash"
    order: 2
    progression:
      maxRank: 1
      cost: 2
    relations:
      - id: edge-17
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-ash-steps"
        weight: 2
        attributes:
          rank: 1
    body: Climb without a rope.
  - kind: entity
    id: tree-ash-memory
    name: Light memory
    category: "@cat-rank"
    parent: "@tree-ash"
    order: 3
    progression:
      maxRank: 1
      cost: 2
    relations:
      - id: edge-18
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-ash-read"
        weight: 2
        attributes:
          rank: 2
    body: Replay what a lamp has seen.
  - kind: entity
    id: tree-ash-whisper
    name: Speak to the Deep
    category: "@cat-rank"
    parent: "@tree-ash"
    order: 4
    progression:
      maxRank: 1
      cost: 3
    relations:
      - id: edge-19
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-ash-memory"
        weight: 2
        attributes:
          rank: 1
      - id: edge-20
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-ash-climb"
        weight: 2
        attributes:
          rank: 1
    body: The Warden answers a question honestly.
  - kind: entity
    id: tree-kestrel
    name: Kestrel upgrades
    category: "@cat-tree"
    order: 2
    progression:
      points: 4
      subjectCategory: "@cat-hero"
    body: Ship upgrades use the same rules as personal skills, with their own points.
  - kind: entity
    id: tree-kestrel-hull
    name: Tarred hull
    category: "@cat-rank"
    parent: "@tree-kestrel"
    order: 0
    progression:
      maxRank: 2
      cost: 1
    body: Survive one more reef hit per rank.
  - kind: entity
    id: tree-kestrel-sail
    name: Storm sail
    category: "@cat-rank"
    parent: "@tree-kestrel"
    order: 1
    progression:
      maxRank: 2
      cost: 1
    relations:
      - id: edge-21
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-kestrel-hull"
        weight: 2
        attributes:
          rank: 1
    body: +2 knots per rank.
  - kind: entity
    id: tree-kestrel-lamp
    name: Bow lamp
    category: "@cat-rank"
    parent: "@tree-kestrel"
    order: 2
    progression:
      maxRank: 1
      cost: 2
    body: See drifting wrecks in the Quiet Deep.
  - kind: entity
    id: tree-kestrel-cabin
    name: Second cabin
    category: "@cat-rank"
    parent: "@tree-kestrel"
    order: 3
    progression:
      maxRank: 1
      cost: 2
    relations:
      - id: edge-22
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-kestrel-hull"
        weight: 2
        attributes:
          rank: 2
    body: Room for Mira.
  - kind: entity
    id: tree-lantern
    name: Lantern constellation
    category: "@cat-tree"
    order: 3
    progression:
      points: 9
      subjectCategory: "@cat-hero"
      look: web
      builds:
        - id: build-watcher
          name: Watcher
          points: 9
          steps:
            - "@tree-lantern-spark"
            - "@tree-lantern-glass"
            - "@tree-lantern-far"
            - "@tree-lantern-truth"
            - "@tree-lantern-harbour"
    body: A constellation opens from any learned neighbour. Press **Builder** to plan a whole path before spending a point.
  - kind: entity
    id: tree-lantern-spark
    name: First spark
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 0
    symbol: flame
    attributes:
      sight: 5
    progression:
      maxRank: 1
      cost: 0
    body: Every lampwright starts here.
  - kind: entity
    id: tree-lantern-wick
    name: Trimmed wick
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 1
    symbol: droplet
    attributes:
      oil: 5
    progression:
      maxRank: 1
      cost: 1
    relations:
      - id: edge-23
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-spark"
        weight: 2
        attributes:
          rank: 1
    body: The flame stops smoking.
  - kind: entity
    id: tree-lantern-glass
    name: Clean glass
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 2
    symbol: eye
    attributes:
      sight: 5
    progression:
      maxRank: 1
      cost: 1
    relations:
      - id: edge-24
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-spark"
        weight: 2
        attributes:
          rank: 1
    body: Light goes further.
  - kind: entity
    id: tree-lantern-breath
    name: Held breath
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 3
    symbol: heart
    attributes:
      calm: 5
    progression:
      maxRank: 1
      cost: 1
    relations:
      - id: edge-25
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-spark"
        weight: 2
        attributes:
          rank: 1
    body: The flame does not shake when you do.
  - kind: entity
    id: tree-lantern-oil
    name: Whale oil
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 4
    symbol: flask-conical
    attributes:
      oil: 8
    progression:
      maxRank: 2
      cost: 1
    relations:
      - id: edge-26
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-wick"
        weight: 2
        attributes:
          rank: 1
    body: Burns longer with every rank.
  - kind: entity
    id: tree-lantern-far
    name: Far light
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 5
    symbol: compass
    attributes:
      sight: 8
    progression:
      maxRank: 2
      cost: 1
    relations:
      - id: edge-27
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-glass"
        weight: 2
        attributes:
          rank: 1
    body: Shows the next reef early.
  - kind: entity
    id: tree-lantern-quiet
    name: Quiet hands
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 6
    symbol: feather
    attributes:
      calm: 8
    progression:
      maxRank: 2
      cost: 1
    relations:
      - id: edge-28
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-breath"
        weight: 2
        attributes:
          rank: 1
    body: The lantern makes no sound.
  - kind: entity
    id: tree-lantern-patience
    name: A keeper’s patience
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 7
    symbol: hourglass
    attributes:
      oil: 15
      calm: 5
    progression:
      maxRank: 1
      cost: 2
      size: notable
    relations:
      - id: edge-29
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-oil"
        weight: 2
        attributes:
          rank: 1
      - id: edge-30
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-far"
        weight: 2
        attributes:
          rank: 1
    body: The lantern lasts a whole night.
  - kind: entity
    id: tree-lantern-truth
    name: Honest light
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 8
    symbol: scan-eye
    attributes:
      sight: 20
    progression:
      maxRank: 1
      cost: 2
      size: notable
    relations:
      - id: edge-31
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-far"
        weight: 2
        attributes:
          rank: 1
      - id: edge-32
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-quiet"
        weight: 2
        attributes:
          rank: 1
    body: Footprints show who left them.
  - kind: entity
    id: tree-lantern-storm
    name: Storm flame
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 9
    symbol: cloud-lightning
    attributes:
      calm: 15
    progression:
      maxRank: 1
      cost: 2
      size: notable
    relations:
      - id: edge-33
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-quiet"
        weight: 2
        attributes:
          rank: 1
      - id: edge-34
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-oil"
        weight: 2
        attributes:
          rank: 1
    body: No wind puts it out.
  - kind: entity
    id: tree-lantern-harbour
    name: The whole harbour
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 10
    symbol: castle
    attributes:
      sight: 30
    progression:
      maxRank: 1
      cost: 3
      size: keystone
    relations:
      - id: edge-35
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-patience"
        weight: 2
        attributes:
          rank: 1
      - id: edge-36
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-truth"
        weight: 2
        attributes:
          rank: 1
    body: Every lamp in Port Ember answers yours.
  - kind: entity
    id: tree-lantern-deep
    name: A light for the Deep
    category: "@cat-rank"
    parent: "@tree-lantern"
    order: 11
    symbol: moon
    attributes:
      calm: 30
      sight: -10
    progression:
      maxRank: 1
      cost: 3
      size: keystone
    relations:
      - id: edge-37
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-truth"
        weight: 2
        attributes:
          rank: 1
      - id: edge-38
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-storm"
        weight: 2
        attributes:
          rank: 1
    body: The Quiet Deep looks back, and does not call.
  - kind: sheet
    id: sheet-map
    name: World map
    order: 1
    view:
      layout: manual
      mode: graph
    placements:
      - id: place-1
        ref:
          project: "@project"
          id: "@loc-port"
        x: 0
        y: 0
      - id: place-2
        ref:
          project: "@project"
          id: "@loc-coast"
        x: 320
        y: -120
      - id: place-3
        ref:
          project: "@project"
          id: "@loc-lighthouse"
        x: 640
        y: -190
      - id: place-4
        ref:
          project: "@project"
          id: "@loc-deep"
        x: 420
        y: 250
      - id: place-5
        ref:
          project: "@project"
          id: "@npc-mira"
        x: -260
        y: -110
      - id: place-6
        ref:
          project: "@project"
          id: "@hero-ash"
        x: -300
        y: 60
      - id: place-7
        ref:
          project: "@project"
          id: "@npc-tam"
        x: -200
        y: 210
      - id: place-8
        ref:
          project: "@project"
          id: "@npc-warden"
        x: 720
        y: 260
      - id: place-9
        ref:
          project: "@project"
          id: "@ship-kestrel"
        x: 170
        y: 330
    links: []
---
Characters, places, items, quests with choices and upgrade trees.