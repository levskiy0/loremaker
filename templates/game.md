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
      - key: blade
        name: Blade length
        type: number
        unit: cm
        min: 0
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
    id: loc-tavern
    name: The Last Lamp
    category: "@cat-place"
    description: A tavern on the pier, two floors high. Mira lives above it and keeps her bench there.
    parent: "@loc-port"
    attributes:
      danger: safe
      mood: Fish soup and gossip
  - kind: entity
    id: loc-pier
    name: Long pier
    category: "@cat-place"
    description: The Kestrel is moored at its end.
    parent: "@loc-port"
    attributes:
      danger: safe
      mood: Ropes and wet boards
  - kind: entity
    id: loc-market
    name: Lamp market
    category: "@cat-place"
    description: Lampwrights sell here every evening. The brass is cheap, the glass is not.
    parent: "@loc-port"
    attributes:
      danger: safe
      mood: Forty lamps, no two alike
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
    id: itm-blade
    name: Keeper’s blade
    category: "@cat-item"
    description: "The short sword of a lighthouse keeper. Its drawing holds the real sizes: change the blade here and the drawing can follow."
    attributes:
      material:
        project: "@project"
        id: "@mat-deepsalt"
      price: 120
      effect: Glows near the Quiet Deep
      blade: 71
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
    id: qst-hound
    name: The hound under the pier
    category: "@cat-process"
    order: 3
    attributes:
      summary: Keep the long pier safe for one night
      coins: 25
      xp: 60
    scenario:
      inputs: []
      variables:
        - key: life
          name: Your life
          type: integer
          value: 6
          min: 0
          max: 6
        - key: hound
          name: Hound life
          type: integer
          value: 12
          min: 0
          max: 12
        - key: charge
          name: Lantern charge
          type: integer
          value: 2
          min: 0
          max: 2
        - key: score
          name: Score
          type: integer
          value: 0
      outputs: []
    relations:
      - id: edge-17
        type: "@rel-appears"
        target:
          project: "@project"
          id: "@loc-pier"
        weight: 3
        attributes: {}
    body: "A short fight that counts: two lives, the charge of the lantern and a score. Open **Values** to change where they start, and an answer to change what it costs."
  - kind: entity
    id: qst-hound-start
    name: The boards creak
    category: "@cat-step"
    parent: "@qst-hound"
    order: 0
    step:
      type: start
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-round"
        weight: 1
    body: Something heavy breathes under the pier. It smells the oil in your lantern.
  - kind: entity
    id: qst-hound-round
    name: The hound circles you
    category: "@cat-step"
    parent: "@qst-hound"
    order: 1
    step:
      type: choice
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-dead"
        weight: 1
        outcome: flash
        label: Flash the lantern
        when:
          op: gt
          left:
            input: charge
          right:
            value: 0
        changes:
          - key: charge
            op: subtract
            by:
              value: 1
          - key: hound
            op: subtract
            by:
              value: 5
          - key: score
            op: add
            by:
              value: 2
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-dead"
        weight: 1
        outcome: strike
        label: Strike with the blade
        changes:
          - key: hound
            op: subtract
            by:
              value: 3
          - key: score
            op: add
            by:
              value: 1
      - id: then-3
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-dead"
        weight: 1
        outcome: rest
        label: Step back and breathe
        changes:
          - key: life
            op: add
            by:
              value: 3
    body: "Your life: {Your life}. Flashes left: {Lantern charge}. The hound still has {Hound life}."
  - kind: entity
    id: qst-hound-dead
    name: Is the hound beaten?
    category: "@cat-step"
    parent: "@qst-hound"
    order: 2
    step:
      type: condition
      when:
        op: lte
        left:
          input: hound
        right:
          value: 0
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-won"
        weight: 1
        outcome: "true"
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-bite"
        weight: 1
        outcome: "false"
  - kind: entity
    id: qst-hound-bite
    name: The hound bites
    category: "@cat-step"
    parent: "@qst-hound"
    order: 3
    step:
      type: step
      changes:
        - key: life
          op: subtract
          by:
            value: 2
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-fallen"
        weight: 1
    body: Cold teeth, and sea water in the wound.
  - kind: entity
    id: qst-hound-fallen
    name: Are you down?
    category: "@cat-step"
    parent: "@qst-hound"
    order: 4
    step:
      type: condition
      when:
        op: lte
        left:
          input: life
        right:
          value: 0
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-lost"
        weight: 1
        outcome: "true"
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@qst-hound-round"
        weight: 1
        outcome: "false"
  - kind: entity
    id: qst-hound-won
    name: Quiet under the pier
    category: "@cat-step"
    parent: "@qst-hound"
    order: 5
    step:
      type: end
      result: won
      changes:
        - key: score
          op: add
          by:
            input: life
    body: "The hound slides back into the water. You kept {Your life} life. Score: {Score}."
  - kind: entity
    id: qst-hound-lost
    name: You wake up at the inn
    category: "@cat-step"
    parent: "@qst-hound"
    order: 6
    step:
      type: end
      result: failed
    body: "Somebody carried you. Score: {Score}. The hound is still out there."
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
      - id: edge-19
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
      - id: edge-20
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
      - id: edge-21
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-ash-memory"
        weight: 2
        attributes:
          rank: 1
      - id: edge-22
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
      - id: edge-23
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
      - id: edge-24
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
      - id: edge-25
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
      - id: edge-26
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
      - id: edge-27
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
      - id: edge-28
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
      - id: edge-29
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
      - id: edge-30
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
      - id: edge-31
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-oil"
        weight: 2
        attributes:
          rank: 1
      - id: edge-32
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
      - id: edge-33
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-far"
        weight: 2
        attributes:
          rank: 1
      - id: edge-34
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
      - id: edge-35
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-quiet"
        weight: 2
        attributes:
          rank: 1
      - id: edge-36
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
      - id: edge-37
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-patience"
        weight: 2
        attributes:
          rank: 1
      - id: edge-38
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
      - id: edge-39
        type: "@rel-needs"
        target:
          project: "@project"
          id: "@tree-lantern-truth"
        weight: 2
        attributes:
          rank: 1
      - id: edge-40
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
  - kind: sheet
    id: draw-world
    name: The world
    order: 2
    view:
      mode: drawing
      layout: manual
    drawing:
      unit: km
      relation: "@rel-road"
      category: "@cat-place"
      grid:
        step: 1
      sheets:
        - id: map
          name: Map
          kind: plan
      shapes:
        - id: sea
          type: area
          sheet: map
          look: water
          points:
            - - 0
              - 0
            - - 64
              - 0
            - - 64
              - 42
            - - 0
              - 42
          name: Ember Sea
        - id: mainland
          type: area
          sheet: map
          look: land
          points:
            - - 0
              - 0
            - - 58
              - 0
            - - 56
              - 5
              - -0.2
            - - 50
              - 9
              - 0.25
            - - 43
              - 9
              - -0.2
            - - 36
              - 13
              - 0.3
            - - 28
              - 15
              - -0.15
            - - 22
              - 21
              - 0.25
            - - 13
              - 25
              - -0.2
            - - 6
              - 32
              - 0.2
            - - 0
              - 34
        - id: cinder
          type: area
          sheet: map
          look: sand
          points:
            - - 36
              - 13
              - 0.3
            - - 28
              - 15
              - -0.1
            - - 25
              - 11
            - - 34
              - 7
            - - 43
              - 9
              - -0.2
        - id: pines
          type: area
          sheet: map
          look: forest
          points:
            - - 6
              - 5
              - 0.3
            - - 18
              - 4
              - 0.2
            - - 21
              - 11
              - 0.3
            - - 12
              - 15
              - 0.3
            - - 5
              - 12
              - 0.3
          name: Whisper pines
        - id: ridge
          type: area
          sheet: map
          look: rock
          points:
            - - 27
              - 2
              - 0.15
            - - 44
              - 1
              - 0.25
            - - 45
              - 5
              - 0.2
            - - 30
              - 6
              - 0.3
          name: Broken ridge
        - id: quiet
          type: area
          sheet: map
          look: zone
          color: "#7a6fb0"
          points:
            - - 38
              - 27
              - 0.41
            - - 54
              - 27
              - 0.41
            - - 54
              - 38
              - 0.41
            - - 38
              - 38
              - 0.41
        - id: ember-river
          type: line
          sheet: map
          look: river
          points:
            - - 23
              - 0
              - -0.2
            - - 23
              - 7
              - 0.25
            - - 17
              - 17
              - -0.2
            - - 18
              - 23.4
          name: Ember river
        - id: road-coast
          type: line
          sheet: map
          look: road
          points:
            - - 13
              - 23
              - 0.12
            - - 24
              - 14
              - -0.12
            - - 32
              - 10
          link:
            from:
              project: "@project"
              id: "@loc-port"
            to:
              project: "@project"
              id: "@loc-coast"
            edge: edge-1
        - id: road-light
          type: line
          sheet: map
          look: path
          points:
            - - 32
              - 10
              - -0.15
            - - 41
              - 7
              - 0.1
            - - 53
              - 4
          link:
            from:
              project: "@project"
              id: "@loc-coast"
            to:
              project: "@project"
              id: "@loc-lighthouse"
            edge: edge-3
        - id: road-deep
          type: line
          sheet: map
          look: border
          points:
            - - 13
              - 23
              - -0.2
            - - 46
              - 32.5
          link:
            from:
              project: "@project"
              id: "@loc-port"
            to:
              project: "@project"
              id: "@loc-deep"
            edge: edge-2
        - id: port
          type: place
          sheet: map
          at:
            - 13
            - 23
          ref:
            project: "@project"
            id: "@loc-port"
        - id: coast
          type: place
          sheet: map
          at:
            - 32
            - 10
          ref:
            project: "@project"
            id: "@loc-coast"
        - id: lighthouse
          type: place
          sheet: map
          at:
            - 53
            - 4
          ref:
            project: "@project"
            id: "@loc-lighthouse"
        - id: deep
          type: place
          sheet: map
          at:
            - 46
            - 32.5
          ref:
            project: "@project"
            id: "@loc-deep"
        - id: sailing
          type: dimension
          sheet: map
          from:
            - 13
            - 23
          to:
            - 46
            - 32.5
          offset: 4
  - kind: sheet
    id: draw-port
    name: Port Ember
    order: 3
    view:
      mode: drawing
      layout: manual
    drawing:
      of:
        project: "@project"
        id: "@loc-port"
      unit: m
      category: "@cat-place"
      grid:
        step: 1
      sheets:
        - id: town
          name: Town
          kind: plan
      shapes:
        - id: shore
          type: area
          sheet: town
          look: land
          points:
            - - 0
              - 0
            - - 180
              - 0
            - - 180
              - 62
              - -0.1
            - - 120
              - 70
              - 0.12
            - - 60
              - 66
              - -0.1
            - - 0
              - 78
        - id: harbour
          type: area
          sheet: town
          look: water
          points:
            - - 0
              - 78
              - 0.1
            - - 60
              - 66
              - -0.12
            - - 120
              - 70
              - 0.1
            - - 180
              - 62
            - - 180
              - 130
            - - 0
              - 130
          name: Harbour
        - id: high-street
          type: line
          sheet: town
          look: road
          width: 6
          points:
            - - 0
              - 36
              - 0.06
            - - 70
              - 44
              - -0.06
            - - 180
              - 34
          name: High street
        - id: pier-lane
          type: line
          sheet: town
          look: road
          width: 4
          points:
            - - 92
              - 43
            - - 92
              - 70
        - id: coast-path
          type: line
          sheet: town
          look: path
          points:
            - - 150
              - 36
              - 0.2
            - - 180
              - 12
          name: To Cinder Coast
        - id: pier
          type: area
          sheet: town
          look: wood
          points:
            - - 88
              - 66
            - - 96
              - 66
            - - 96
              - 112
            - - 88
              - 112
          ref:
            project: "@project"
            id: "@loc-pier"
        - id: square
          type: area
          sheet: town
          look: sand
          points:
            - - 28
              - 10
            - - 62
              - 10
            - - 62
              - 34
            - - 28
              - 34
          ref:
            project: "@project"
            id: "@loc-market"
        - id: tavern
          type: area
          sheet: town
          look: building
          points:
            - - 100
              - 50
            - - 112
              - 50
            - - 112
              - 59
            - - 100
              - 59
          ref:
            project: "@project"
            id: "@loc-tavern"
        - id: house-1
          type: area
          sheet: town
          look: building
          points:
            - - 72
              - 12
            - - 86
              - 12
            - - 86
              - 22
            - - 72
              - 22
        - id: house-2
          type: area
          sheet: town
          look: building
          points:
            - - 92
              - 10
            - - 104
              - 10
            - - 104
              - 23
            - - 92
              - 23
        - id: house-3
          type: area
          sheet: town
          look: building
          points:
            - - 112
              - 14
            - - 128
              - 14
            - - 128
              - 24
            - - 112
              - 24
        - id: house-4
          type: area
          sheet: town
          look: building
          points:
            - - 134
              - 10
            - - 144
              - 10
            - - 144
              - 24
            - - 134
              - 24
        - id: house-5
          type: area
          sheet: town
          look: building
          points:
            - - 8
              - 48
            - - 21
              - 48
            - - 21
              - 58
            - - 8
              - 58
        - id: house-6
          type: area
          sheet: town
          look: building
          points:
            - - 28
              - 48
            - - 39
              - 48
            - - 39
              - 57
            - - 28
              - 57
        - id: house-7
          type: area
          sheet: town
          look: building
          points:
            - - 48
              - 50
            - - 64
              - 50
            - - 64
              - 59
            - - 48
              - 59
        - id: house-8
          type: area
          sheet: town
          look: building
          points:
            - - 122
              - 48
            - - 136
              - 48
            - - 136
              - 58
            - - 122
              - 58
        - id: house-9
          type: area
          sheet: town
          look: building
          points:
            - - 144
              - 46
            - - 157
              - 46
            - - 157
              - 57
            - - 144
              - 57
        - id: stalls
          type: item
          sheet: town
          size:
            - 3
            - 2
          at:
            - 34
            - 17
          count: 6
          step: 4.5
          look: table
        - id: stalls-2
          type: item
          sheet: town
          size:
            - 3
            - 2
          at:
            - 34
            - 26
          count: 6
          step: 4.5
          look: table
        - id: kestrel
          type: item
          sheet: town
          size:
            - 5
            - 18
          at:
            - 103
            - 98
          color: "#77c8ef"
          ref:
            project: "@project"
            id: "@ship-kestrel"
        - id: pier-length
          type: dimension
          sheet: town
          from:
            - 88
            - 66
          to:
            - 88
            - 112
          offset: -6
  - kind: sheet
    id: draw-tavern
    name: The Last Lamp
    order: 4
    view:
      mode: drawing
      layout: manual
    drawing:
      of:
        project: "@project"
        id: "@loc-tavern"
      unit: m
      grid:
        step: 0.5
      sheets:
        - id: ground
          name: Ground floor
          kind: plan
          level: 0
          height: 3.2
        - id: upper
          name: Upper floor
          kind: plan
          level: 3.2
          height: 2.8
        - id: section-a
          name: Section A
          kind: section
          line:
            - - -1.5
              - 4
            - - 13.5
              - 4
        - id: facade
          name: Facade
          kind: facade
          line:
            - - -1.5
              - 10
            - - 13.5
              - 10
          depth: 2
      shapes:
        - id: taproom
          type: room
          sheet: ground
          points:
            - - 0
              - 0
            - - 8
              - 0
            - - 8
              - 9
            - - 0
              - 9
          name: Taproom
          look: hall
        - id: kitchen
          type: room
          sheet: ground
          points:
            - - 8
              - 0
            - - 12
              - 0
            - - 12
              - 5
            - - 8
              - 5
          name: Kitchen
          look: service
        - id: store
          type: room
          sheet: ground
          points:
            - - 8
              - 5
            - - 12
              - 5
            - - 12
              - 9
            - - 8
              - 9
          name: Store
          look: service
        - id: ground-shell
          type: wall
          sheet: ground
          width: 0.4
          points:
            - - 0
              - 0
            - - 12
              - 0
            - - 12
              - 9
            - - 0
              - 9
            - - 0
              - 0
        - id: g-inner
          type: wall
          sheet: ground
          points:
            - - 8
              - 0
            - - 8
              - 9
        - id: g-cross
          type: wall
          sheet: ground
          points:
            - - 8
              - 5
            - - 12
              - 5
        - id: front
          type: door
          sheet: ground
          at:
            - 3
            - 9
          width: 1.6
          look: double
        - id: to-kitchen
          type: door
          sheet: ground
          at:
            - 8
            - 2.5
          turn: 90
        - id: to-store
          type: door
          sheet: ground
          at:
            - 10
            - 5
        - id: window-1
          type: door
          sheet: ground
          at:
            - 6
            - 9
          width: 1.4
          look: window
        - id: window-2
          type: door
          sheet: ground
          at:
            - 0
            - 4
          turn: 90
          width: 1.4
          look: window
        - id: bar
          type: item
          sheet: ground
          look: shelf
          size:
            - 0.8
            - 4
          at:
            - 6.6
            - 3.5
          high: 1.1
          name: Bar
        - id: tables
          type: item
          sheet: ground
          look: round
          size:
            - 1.2
            - 1.2
          at:
            - 1.8
            - 3.9
          count: 2
          step: 2.1
          high: 0.75
        - id: tables-2
          type: item
          sheet: ground
          look: round
          size:
            - 1.2
            - 1.2
          at:
            - 1.8
            - 6.4
          count: 2
          step: 2.1
          high: 0.75
        - id: stove
          type: item
          sheet: ground
          size:
            - 1.4
            - 0.8
          at:
            - 10.9
            - 3.8
          high: 0.9
          name: Stove
        - id: stairs-up
          type: lift
          sheet: ground
          at:
            - 1.4
            - 1.4
          width: 2
          to:
            sheet: upper
        - id: g-width
          type: dimension
          sheet: ground
          from:
            - 0
            - 0
          to:
            - 12
            - 0
          offset: 1.2
        - id: g-depth
          type: dimension
          sheet: ground
          from:
            - 12
            - 0
          to:
            - 12
            - 9
          offset: 1.2
        - id: landing
          type: room
          sheet: upper
          points:
            - - 0
              - 0
            - - 4
              - 0
            - - 4
              - 9
            - - 0
              - 9
          name: Landing
          look: open
        - id: mira-room
          type: room
          sheet: upper
          points:
            - - 4
              - 0
            - - 12
              - 0
            - - 12
              - 5
            - - 4
              - 5
          name: Mira’s workshop
        - id: guest
          type: room
          sheet: upper
          points:
            - - 4
              - 5
            - - 12
              - 5
            - - 12
              - 9
            - - 4
              - 9
          name: Guest room
        - id: upper-shell
          type: wall
          sheet: upper
          width: 0.4
          points:
            - - 0
              - 0
            - - 12
              - 0
            - - 12
              - 9
            - - 0
              - 9
            - - 0
              - 0
        - id: u-inner
          type: wall
          sheet: upper
          points:
            - - 4
              - 0
            - - 4
              - 9
        - id: u-cross
          type: wall
          sheet: upper
          points:
            - - 4
              - 5
            - - 12
              - 5
        - id: to-mira
          type: door
          sheet: upper
          at:
            - 4
            - 3.4
          turn: 90
        - id: to-guest
          type: door
          sheet: upper
          at:
            - 4
            - 6.5
          turn: 90
        - id: u-window-1
          type: door
          sheet: upper
          at:
            - 3
            - 9
          width: 1.4
          look: window
        - id: u-window-2
          type: door
          sheet: upper
          at:
            - 8
            - 9
          width: 1.8
          look: window
        - id: bench
          type: item
          sheet: upper
          look: table
          size:
            - 3
            - 0.9
          at:
            - 8
            - 3.9
          high: 0.9
          name: Lens bench
        - id: bed
          type: item
          sheet: upper
          size:
            - 2
            - 1.6
          at:
            - 10.6
            - 7.8
          high: 0.5
          name: Bed
        - id: stairs-down
          type: lift
          sheet: upper
          at:
            - 1.4
            - 1.4
          width: 2
          to:
            sheet: ground
        - id: mira
          type: place
          sheet: upper
          at:
            - 6
            - 2
          ref:
            project: "@project"
            id: "@npc-mira"
        - id: roof-a
          type: area
          sheet: section-a
          look: wood
          points:
            - - 0.8
              - -6
            - - 7.5
              - -9
            - - 14.2
              - -6
          name: Roof
        - id: height-a
          type: dimension
          sheet: section-a
          from:
            - 13.7
            - 0
          to:
            - 13.7
            - -6
          offset: -1.3
        - id: roof-f
          type: area
          sheet: facade
          look: wood
          points:
            - - 0.8
              - -6
            - - 7.5
              - -9
            - - 14.2
              - -6
        - id: sign
          type: item
          sheet: facade
          size:
            - 2.4
            - 0.7
          at:
            - 4.5
            - -2.75
          name: The Last Lamp
          color: "#f5c65d"
  - kind: sheet
    id: draw-blade
    name: Keeper’s blade
    order: 5
    view:
      mode: drawing
      layout: manual
    drawing:
      of:
        project: "@project"
        id: "@itm-blade"
      unit: cm
      grid:
        step: 1
      sheets:
        - id: front
          name: Front
          kind: view
        - id: side
          name: Side
          kind: view
      shapes:
        - id: blade
          type: area
          sheet: front
          look: steel
          points:
            - - -2.6
              - 71
            - - -2.2
              - 12
              - 0.18
            - - 0
              - 0
              - 0.18
            - - 2.2
              - 12
            - - 2.6
              - 71
          name: Blade
        - id: fuller
          type: line
          sheet: front
          look: thin
          points:
            - - 0
              - 14
            - - 0
              - 60
        - id: guard
          type: area
          sheet: front
          look: gold
          points:
            - - -9
              - 71
            - - 9
              - 71
              - 0.9
            - - 9
              - 74
              - 0.12
            - - -9
              - 74
              - 0.9
          name: Guard
        - id: grip
          type: area
          sheet: front
          look: leather
          points:
            - - -1.7
              - 74.5
            - - 1.7
              - 74.5
              - -0.08
            - - 1.5
              - 87.5
            - - -1.5
              - 87.5
              - -0.08
          name: Grip
        - id: pommel
          type: area
          sheet: front
          look: gold
          points:
            - - 0
              - 87.2
              - 0.414
            - - 2.4
              - 89.6
              - 0.414
            - - 0
              - 92
              - 0.414
            - - -2.4
              - 89.6
              - 0.414
        - id: whole
          type: dimension
          sheet: front
          from:
            - -2.6
            - 0
          to:
            - -2.6
            - 92
          offset: -16
        - id: blade-size
          type: dimension
          sheet: front
          from:
            - -2.6
            - 0
          to:
            - -2.6
            - 71
          offset: -9
          field:
            ref:
              project: "@project"
              id: "@itm-blade"
            path:
              - blade
        - id: guard-size
          type: dimension
          sheet: front
          from:
            - -9
            - 71
          to:
            - 9
            - 71
          offset: 5
        - id: grip-size
          type: dimension
          sheet: front
          from:
            - 1.7
            - 74.5
          to:
            - 1.7
            - 87.5
          offset: 10
        - id: blade-side
          type: area
          sheet: side
          look: steel
          points:
            - - -0.35
              - 72
            - - -0.3
              - 10
            - - 0
              - 0
            - - 0.3
              - 10
            - - 0.35
              - 72
        - id: guard-side
          type: area
          sheet: side
          look: gold
          points:
            - - -1.4
              - 71
            - - 1.4
              - 71
            - - 1.4
              - 74
            - - -1.4
              - 74
        - id: grip-side
          type: area
          sheet: side
          look: leather
          points:
            - - -1.2
              - 74
            - - 1.2
              - 74
              - -0.08
            - - 1.1
              - 87.5
            - - -1.1
              - 87.5
              - -0.08
        - id: pommel-side
          type: area
          sheet: side
          look: gold
          points:
            - - 0
              - 87.2
              - 0.414
            - - 1.8
              - 89.6
              - 0.414
            - - 0
              - 92
              - 0.414
            - - -1.8
              - 89.6
              - 0.414
        - id: thick
          type: dimension
          sheet: side
          from:
            - -1.4
            - 71
          to:
            - 1.4
            - 71
          offset: 5
        - id: whole-side
          type: dimension
          sheet: side
          from:
            - 0
            - 0
          to:
            - 0
            - 92
          offset: -8
  - kind: sheet
    id: draw-lighthouse
    name: Old lighthouse
    order: 6
    view:
      mode: drawing
      layout: manual
    drawing:
      of:
        project: "@project"
        id: "@loc-lighthouse"
      unit: m
      grid:
        step: 0.5
      sheets:
        - id: base
          name: Entrance
          kind: plan
          level: 0
          height: 4
        - id: watch
          name: Watch room
          kind: plan
          level: 4
          height: 3.5
        - id: lamp
          name: Lamp room
          kind: plan
          level: 7.5
          height: 3
        - id: section-a
          name: Section A
          kind: section
          line:
            - - -1
              - 5
            - - 16
              - 5
      shapes:
        - id: base-room
          type: room
          sheet: base
          points:
            - - 0.5
              - 5
              - 0.414
            - - 5
              - 0.5
              - 0.414
            - - 9.5
              - 5
              - 0.414
            - - 5
              - 9.5
              - 0.414
          name: Oil store
          look: service
        - id: base-wall
          type: wall
          sheet: base
          width: 0.6
          points:
            - - 0.5
              - 5
              - 0.414
            - - 5
              - 0.5
              - 0.414
            - - 9.5
              - 5
              - 0.414
            - - 5
              - 9.5
              - 0.414
            - - 0.5
              - 5
        - id: hut
          type: room
          sheet: base
          points:
            - - 9.5
              - 2.5
            - - 14.5
              - 2.5
            - - 14.5
              - 7.5
            - - 9.5
              - 7.5
          name: Keeper’s hut
          look: hall
        - id: hut-wall
          type: wall
          sheet: base
          width: 0.3
          points:
            - - 9.5
              - 2.5
            - - 14.5
              - 2.5
            - - 14.5
              - 7.5
            - - 9.5
              - 7.5
        - id: hut-door
          type: door
          sheet: base
          at:
            - 12
            - 7.5
          width: 1.2
        - id: tower-door
          type: door
          sheet: base
          at:
            - 9.5
            - 5
          turn: 90
          width: 1
        - id: hut-window
          type: door
          sheet: base
          at:
            - 14.5
            - 5
          turn: 90
          width: 1.2
          look: window
        - id: barrels
          type: item
          sheet: base
          look: round
          size:
            - 0.8
            - 0.8
          at:
            - 3.1
            - 7.3
          count: 3
          step: 1
          high: 1.1
          name: Oil barrels
        - id: hut-bed
          type: item
          sheet: base
          size:
            - 1
            - 2
          at:
            - 13.8
            - 3.8
          high: 0.5
          name: Bed
        - id: hut-table
          type: item
          sheet: base
          look: table
          size:
            - 1.2
            - 0.8
          at:
            - 11.2
            - 3.3
          high: 0.75
          name: Table
        - id: up-1
          type: lift
          sheet: base
          at:
            - 4
            - 3
          width: 1.4
          to:
            sheet: watch
        - id: tower-width
          type: dimension
          sheet: base
          from:
            - 0.5
            - 5
          to:
            - 9.5
            - 5
          offset: -6
        - id: watch-room
          type: room
          sheet: watch
          points:
            - - 1
              - 5
              - 0.414
            - - 5
              - 1
              - 0.414
            - - 9
              - 5
              - 0.414
            - - 5
              - 9
              - 0.414
          name: Watch room
          look: hall
        - id: watch-wall
          type: wall
          sheet: watch
          width: 0.6
          points:
            - - 1
              - 5
              - 0.414
            - - 5
              - 1
              - 0.414
            - - 9
              - 5
              - 0.414
            - - 5
              - 9
              - 0.414
            - - 1
              - 5
        - id: down-1
          type: lift
          sheet: watch
          at:
            - 4
            - 3
          width: 1.4
          to:
            sheet: base
        - id: up-2
          type: lift
          sheet: watch
          at:
            - 6.5
            - 3.2
          width: 1.2
          to:
            sheet: lamp
        - id: log-desk
          type: item
          sheet: watch
          look: table
          size:
            - 2
            - 0.8
          at:
            - 5
            - 7.4
          high: 0.8
          name: Log desk
        - id: sea-window
          type: door
          sheet: watch
          at:
            - 1
            - 5
          turn: 90
          width: 1.4
          look: window
        - id: warden
          type: place
          sheet: watch
          at:
            - 3
            - 5.6
          ref:
            project: "@project"
            id: "@npc-warden"
        - id: lamp-room
          type: room
          sheet: lamp
          points:
            - - 1.7999999999999998
              - 5
              - 0.414
            - - 5
              - 1.7999999999999998
              - 0.414
            - - 8.2
              - 5
              - 0.414
            - - 5
              - 8.2
              - 0.414
          name: Lamp room
          look: open
        - id: lamp-wall
          type: wall
          sheet: lamp
          width: 0.6
          points:
            - - 1.7999999999999998
              - 5
              - 0.414
            - - 5
              - 1.7999999999999998
              - 0.414
            - - 8.2
              - 5
              - 0.414
            - - 5
              - 8.2
              - 0.414
            - - 1.7999999999999998
              - 5
        - id: lamp-glass
          type: item
          sheet: lamp
          look: round
          size:
            - 2
            - 2
          at:
            - 5
            - 5
          high: 2
          name: The dead lamp
          color: "#f5c65d"
        - id: down-2
          type: lift
          sheet: lamp
          at:
            - 6.5
            - 3.2
          width: 1.2
          to:
            sheet: watch
        - id: cap
          type: area
          sheet: section-a
          look: steel
          points:
            - - 2.4
              - -10.5
            - - 6
              - -13
            - - 9.6
              - -10.5
          name: Cap
        - id: tower-height
          type: dimension
          sheet: section-a
          from:
            - 1
            - -13
          to:
            - 1
            - 0
          offset: -1.8
  - kind: sheet
    id: draw-kestrel
    name: Kestrel
    order: 7
    view:
      mode: drawing
      layout: manual
    drawing:
      of:
        project: "@project"
        id: "@ship-kestrel"
      unit: m
      grid:
        step: 0.5
      sheets:
        - id: deck
          name: Deck
          kind: plan
          level: 2.2
          height: 2.2
        - id: hold
          name: Hold
          kind: plan
          level: 0
          height: 2.2
        - id: side
          name: Side
          kind: view
      shapes:
        - id: deck-planks
          type: area
          sheet: deck
          look: wood
          points:
            - - 0
              - 2.5
              - 0.16
            - - 5
              - 0.2
            - - 16
              - 0.4
              - 0.15
            - - 18
              - 1.5
            - - 18
              - 3.5
              - 0.15
            - - 16
              - 4.6
            - - 5
              - 4.8
              - 0.16
        - id: cabin
          type: room
          sheet: deck
          points:
            - - 12.5
              - 1.1
            - - 16.5
              - 1.1
            - - 16.5
              - 3.9
            - - 12.5
              - 3.9
          name: Cabin
          look: hall
        - id: cabin-wall
          type: wall
          sheet: deck
          width: 0.15
          points:
            - - 12.5
              - 1.1
            - - 16.5
              - 1.1
            - - 16.5
              - 3.9
            - - 12.5
              - 3.9
            - - 12.5
              - 1.1
        - id: cabin-door
          type: door
          sheet: deck
          at:
            - 12.5
            - 2.5
          turn: 90
          width: 0.8
        - id: cabin-bunk
          type: item
          sheet: deck
          size:
            - 1.9
            - 0.8
          at:
            - 15.4
            - 1.7
          high: 0.5
          name: Bunk
        - id: fore-mast
          type: item
          sheet: deck
          look: column
          size:
            - 0.4
            - 0.4
          at:
            - 5.5
            - 2.5
          name: Fore mast
        - id: main-mast
          type: item
          sheet: deck
          look: column
          size:
            - 0.45
            - 0.45
          at:
            - 10.2
            - 2.5
          name: Main mast
        - id: wheel
          type: item
          sheet: deck
          look: round
          size:
            - 0.8
            - 0.8
          at:
            - 17.2
            - 2.5
          high: 1.2
          name: Wheel
        - id: hatch
          type: lift
          sheet: deck
          at:
            - 7.8
            - 2.5
          width: 1.2
          to:
            sheet: hold
        - id: ship-length
          type: dimension
          sheet: deck
          from:
            - 0
            - 2.5
          to:
            - 18
            - 2.5
          offset: -4
        - id: ship-width
          type: dimension
          sheet: deck
          from:
            - 18
            - 0.2
          to:
            - 18
            - 4.8
          offset: 1.5
        - id: hold-planks
          type: area
          sheet: hold
          look: wood
          points:
            - - 0
              - 2.5
              - 0.16
            - - 5
              - 0.2
            - - 16
              - 0.4
              - 0.15
            - - 18
              - 1.5
            - - 18
              - 3.5
              - 0.15
            - - 16
              - 4.6
            - - 5
              - 4.8
              - 0.16
        - id: cargo
          type: room
          sheet: hold
          points:
            - - 4.5
              - 0.9
            - - 11.5
              - 0.9
            - - 11.5
              - 4.1000000000000005
            - - 4.5
              - 4.1000000000000005
          name: Cargo
          look: service
        - id: galley
          type: room
          sheet: hold
          points:
            - - 11.5
              - 0.9
            - - 15.5
              - 0.9
            - - 15.5
              - 4.1000000000000005
            - - 11.5
              - 4.1000000000000005
          name: Galley
          look: hall
        - id: bulkhead
          type: wall
          sheet: hold
          width: 0.15
          points:
            - - 11.5
              - 0.9
            - - 11.5
              - 4.1
        - id: galley-door
          type: door
          sheet: hold
          at:
            - 11.5
            - 2.5
          turn: 90
          width: 0.8
        - id: crates
          type: item
          sheet: hold
          size:
            - 0.7
            - 0.7
          at:
            - 5.2
            - 1.4
          count: 4
          step: 1.1
          high: 1
          name: Crates
        - id: galley-stove
          type: item
          sheet: hold
          size:
            - 0.8
            - 0.8
          at:
            - 14.9
            - 1.5
          high: 0.9
          name: Stove
        - id: ladder
          type: lift
          sheet: hold
          at:
            - 7.8
            - 2.5
          width: 1.2
          to:
            sheet: deck
        - id: side-sea
          type: area
          sheet: side
          look: water
          points:
            - - -4
              - 0
            - - 23
              - 0
            - - 23
              - 3
            - - -4
              - 3
        - id: side-hull
          type: area
          sheet: side
          look: wood
          points:
            - - -0.6
              - -2.6
            - - 5
              - -2
            - - 13
              - -2
            - - 18.2
              - -2.8
            - - 17.4
              - 0.9
              - 0.06
            - - 3
              - 1.1
              - 0.1
          name: Hull
        - id: side-cabin
          type: area
          sheet: side
          look: building
          points:
            - - 12.5
              - -2
            - - 12.5
              - -3.9
            - - 16.6
              - -4.1
            - - 16.6
              - -2.55
        - id: side-fore
          type: line
          sheet: side
          look: edge
          points:
            - - 5.5
              - -2
            - - 5.5
              - -12.5
        - id: side-main
          type: line
          sheet: side
          look: edge
          points:
            - - 10.2
              - -2
            - - 10.2
              - -14.5
        - id: bowsprit
          type: line
          sheet: side
          look: edge
          points:
            - - 0
              - -2.6
            - - -3
              - -4
        - id: jib
          type: area
          sheet: side
          look: zone
          color: "#e8dcc0"
          points:
            - - -2.8
              - -4.2
            - - 5.2
              - -12
            - - 4.8
              - -3.6
          name: Jib
        - id: fore-sail
          type: area
          sheet: side
          look: zone
          color: "#e8dcc0"
          points:
            - - 5.8
              - -11.8
            - - 9.7
              - -9.4
            - - 9.7
              - -3.4
            - - 5.8
              - -3.4
        - id: main-sail
          type: area
          sheet: side
          look: zone
          color: "#e8dcc0"
          points:
            - - 10.5
              - -13.8
            - - 17.5
              - -10.5
            - - 17.8
              - -4.8
            - - 10.5
              - -4.6
          name: Main sail
        - id: mast-height
          type: dimension
          sheet: side
          from:
            - 18.2
            - -14.5
          to:
            - 18.2
            - 0
          offset: 2
---
Characters, places, items, quests with choices and upgrade trees.