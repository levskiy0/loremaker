---
lore: 2
kind: template
id: design-system
name: Design system
parameters:
  - {key: accent, name: Accent color, type: text, default: '#3b5bdb'}
documents:
  - kind: category
    id: token
    name: Design token
    attributes:
      - {key: group, name: Group, type: enum, required: true, options: [color, space, type]}
      - {key: value, name: Value, type: text, required: true}
  - kind: category
    id: component
    name: Component
    attributes:
      - {key: status, name: Status, type: enum, default: draft, options: [draft, stable, deprecated]}
  - kind: category
    id: button
    name: Button
    parent: '@component'
    attributes:
      - {key: variant, name: Variant, type: enum, default: primary, options: [primary, secondary, quiet]}
      - {key: text, name: Button text, type: text}
  - kind: relation
    id: uses-token
    name: Uses token
    source: '@component'
    target: '@token'
samples:
  - kind: entity
    id: color-accent
    category: '@token'
    name: Accent
    attributes: {group: color, value: {$param: accent}}
  - kind: entity
    id: space-control
    category: '@token'
    name: Control padding
    attributes: {group: space, value: 8px}
  - kind: entity
    id: save-button
    category: '@button'
    name: Save button
    attributes: {status: stable, text: Save}
    relations:
      - {id: color, type: '@uses-token', weight: 3, target: {project: '@project', id: '@color-accent'}}
      - {id: space, type: '@uses-token', weight: 2, target: {project: '@project', id: '@space-control'}}
---
Tokens, components and a button that inherits the component schema.
