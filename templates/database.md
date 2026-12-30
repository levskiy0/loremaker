---
lore: 2
kind: template
id: database
name: Database
requires: []
documents:
  - kind: category
    id: cat-database
    name: Databases
    color: "#73cdb5"
    shape: hexagon
    symbol: database
    attributes:
      - key: engine
        name: Engine
        type: text
      - key: host
        name: Host
        type: text
    presentation:
      kind: profile
      subtitle: engine
      facts:
        - host
  - kind: category
    id: cat-table
    name: Tables
    color: "#77c8ef"
    shape: square
    symbol: table-2
    renderer: table
    children: rows
    allowedChildren:
      - "@cat-column"
    attributes:
      - key: purpose
        name: Purpose
        type: text
    presentation:
      kind: table
      rows: "@cat-column"
      noun: column
      columns:
        - key: name
          label: Name
          type: text
        - key: sqlType
          label: Type
          type: sql
          origin: "@cat-column"
        - key: primaryKey
          label: Key
          type: key
          origin: "@cat-column"
        - key: nullable
          label: Nullable
          type: boolean
          origin: "@cat-column"
        - key: defaultValue
          label: Default
          type: text
          origin: "@cat-column"
        - key: rel-references
          label: References
          type: relation
        - key: note
          label: Note
          type: text
          origin: "@cat-column"
  - kind: category
    id: cat-column
    name: Columns
    color: "#80d6ad"
    symbol: columns-3
    attributes:
      - key: sqlType
        name: SQL type
        type: text
        default: text
      - key: primaryKey
        name: Primary key
        type: boolean
        default: false
      - key: nullable
        name: Nullable
        type: boolean
        default: false
      - key: defaultValue
        name: Default
        type: text
      - key: note
        name: Note
        type: text
    presentation:
      kind: column
      type: sqlType
      primaryKey: primaryKey
      nullable: nullable
      default: defaultValue
      note: note
      references: "@rel-references"
  - kind: relation
    id: rel-references
    name: references
    source: "@cat-column"
    target: "@cat-column"
    attributes:
      - key: onDelete
        name: On delete
        type: enum
        options:
          - key: restrict
            name: Restrict
          - key: cascade
            name: Cascade
          - key: set-null
            name: Set null
  - kind: category
    id: cat-rule
    name: Rules
    color: "#c9a5f2"
    symbol: shield
    attributes:
      - key: kind
        name: Kind
        type: enum
        options:
          - key: check
            name: Check
          - key: unique
            name: Unique
          - key: trigger
            name: Trigger
          - key: convention
            name: Convention
      - key: expression
        name: Expression
        type: text
    presentation:
      kind: profile
      subtitle: expression
      status: kind
      facts: []
  - kind: category
    id: cat-migration
    name: Migrations
    color: "#f2938c"
    shape: square
    symbol: git-branch
    attributes:
      - key: state
        name: State
        type: enum
        options:
          - key: planned
            name: Planned
          - key: testing
            name: Testing
          - key: applied
            name: Applied
        default: planned
      - key: starts
        name: Starts
        type: date
      - key: ends
        name: Ends
        type: date
      - key: risk
        name: Risk
        type: text
      - key: script
        name: SQL file
        type: file
    presentation:
      kind: profile
      subtitle: risk
      status: state
      facts:
        - starts
        - ends
  - kind: relation
    id: rel-guards
    name: guards
    source: "@cat-rule"
    target:
      - "@cat-table"
      - "@cat-column"
    attributes: []
  - kind: relation
    id: rel-changes
    name: changes
    source: "@cat-migration"
    target: "@cat-table"
    attributes: []
  - kind: sheet
    id: sheet-migrations
    name: Migrations
    order: 2
    view:
      layout: manual
      mode: timeline
      category: "@cat-migration"
      start: starts
      end: ends
    placements: []
    links: []
samples:
  - kind: entity
    id: db-market
    name: market
    category: "@cat-database"
    attributes:
      engine: PostgreSQL 17
      host: db.internal
    body: One database, one schema. Money is stored in cents as `integer`, times in UTC as `timestamptz`.
  - kind: entity
    id: tbl-customers
    name: customers
    category: "@cat-table"
    parent: "@db-market"
    attributes:
      purpose: People who can place an order
    order: 1
  - kind: entity
    id: col-customers-id
    name: id
    category: "@cat-column"
    parent: "@tbl-customers"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
      defaultValue: identity
  - kind: entity
    id: col-customers-email
    name: email
    category: "@cat-column"
    parent: "@tbl-customers"
    order: 2
    attributes:
      sqlType: text
      note: Unique, lower case
  - kind: entity
    id: col-customers-name
    name: name
    category: "@cat-column"
    parent: "@tbl-customers"
    order: 3
    attributes:
      sqlType: text
  - kind: entity
    id: col-customers-created-at
    name: created_at
    category: "@cat-column"
    parent: "@tbl-customers"
    order: 4
    attributes:
      sqlType: timestamptz
      defaultValue: now()
  - kind: entity
    id: tbl-addresses
    name: addresses
    category: "@cat-table"
    parent: "@db-market"
    attributes:
      purpose: Where parcels go
    order: 2
  - kind: entity
    id: col-addresses-id
    name: id
    category: "@cat-column"
    parent: "@tbl-addresses"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
      defaultValue: identity
  - kind: entity
    id: col-addresses-customer-id
    name: customer_id
    category: "@cat-column"
    parent: "@tbl-addresses"
    order: 2
    attributes:
      sqlType: bigint
    relations:
      - id: edge-1
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-customers-id"
        weight: 2
        attributes:
          onDelete: cascade
  - kind: entity
    id: col-addresses-line
    name: line
    category: "@cat-column"
    parent: "@tbl-addresses"
    order: 3
    attributes:
      sqlType: text
  - kind: entity
    id: col-addresses-city
    name: city
    category: "@cat-column"
    parent: "@tbl-addresses"
    order: 4
    attributes:
      sqlType: text
  - kind: entity
    id: col-addresses-postcode
    name: postcode
    category: "@cat-column"
    parent: "@tbl-addresses"
    order: 5
    attributes:
      sqlType: varchar(12)
  - kind: entity
    id: col-addresses-country
    name: country
    category: "@cat-column"
    parent: "@tbl-addresses"
    order: 6
    attributes:
      sqlType: char(2)
      note: ISO 3166-1
  - kind: entity
    id: tbl-categories
    name: categories
    category: "@cat-table"
    description: A category can sit inside another one.
    parent: "@db-market"
    attributes:
      purpose: The shop menu
    order: 3
  - kind: entity
    id: col-categories-id
    name: id
    category: "@cat-column"
    parent: "@tbl-categories"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
      defaultValue: identity
  - kind: entity
    id: col-categories-parent-id
    name: parent_id
    category: "@cat-column"
    parent: "@tbl-categories"
    order: 2
    attributes:
      sqlType: bigint
      nullable: true
    relations:
      - id: edge-2
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-categories-id"
        weight: 2
        attributes:
          onDelete: set-null
  - kind: entity
    id: col-categories-title
    name: title
    category: "@cat-column"
    parent: "@tbl-categories"
    order: 3
    attributes:
      sqlType: text
  - kind: entity
    id: tbl-products
    name: products
    category: "@cat-table"
    parent: "@db-market"
    attributes:
      purpose: What the shop sells
    order: 4
  - kind: entity
    id: col-products-id
    name: id
    category: "@cat-column"
    parent: "@tbl-products"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
      defaultValue: identity
  - kind: entity
    id: col-products-category-id
    name: category_id
    category: "@cat-column"
    parent: "@tbl-products"
    order: 2
    attributes:
      sqlType: bigint
    relations:
      - id: edge-3
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-categories-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-products-sku
    name: sku
    category: "@cat-column"
    parent: "@tbl-products"
    order: 3
    attributes:
      sqlType: varchar(32)
      note: Unique
  - kind: entity
    id: col-products-title
    name: title
    category: "@cat-column"
    parent: "@tbl-products"
    order: 4
    attributes:
      sqlType: text
  - kind: entity
    id: col-products-price-cents
    name: price_cents
    category: "@cat-column"
    parent: "@tbl-products"
    order: 5
    attributes:
      sqlType: integer
      note: "Check: zero or more"
  - kind: entity
    id: col-products-active
    name: active
    category: "@cat-column"
    parent: "@tbl-products"
    order: 6
    attributes:
      sqlType: boolean
      defaultValue: "true"
  - kind: entity
    id: tbl-stock
    name: stock
    category: "@cat-table"
    parent: "@db-market"
    attributes:
      purpose: How many are left
    order: 5
  - kind: entity
    id: col-stock-product-id
    name: product_id
    category: "@cat-column"
    parent: "@tbl-stock"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
    relations:
      - id: edge-4
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-products-id"
        weight: 2
        attributes:
          onDelete: cascade
  - kind: entity
    id: col-stock-on-hand
    name: on_hand
    category: "@cat-column"
    parent: "@tbl-stock"
    order: 2
    attributes:
      sqlType: integer
      defaultValue: "0"
  - kind: entity
    id: col-stock-reserved
    name: reserved
    category: "@cat-column"
    parent: "@tbl-stock"
    order: 3
    attributes:
      sqlType: integer
      defaultValue: "0"
      note: Never above on_hand
  - kind: entity
    id: tbl-orders
    name: orders
    category: "@cat-table"
    description: An order never changes its lines after payment. A correction is a new order or a refund.
    parent: "@db-market"
    attributes:
      purpose: One checkout
    order: 6
    mark: star
    body: |-
      ```sql
      select status, count(*), sum(total_cents) from orders group by status;
      ```
  - kind: entity
    id: col-orders-id
    name: id
    category: "@cat-column"
    parent: "@tbl-orders"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
      defaultValue: identity
  - kind: entity
    id: col-orders-customer-id
    name: customer_id
    category: "@cat-column"
    parent: "@tbl-orders"
    order: 2
    attributes:
      sqlType: bigint
    relations:
      - id: edge-5
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-customers-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-orders-address-id
    name: address_id
    category: "@cat-column"
    parent: "@tbl-orders"
    order: 3
    attributes:
      sqlType: bigint
    relations:
      - id: edge-6
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-addresses-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-orders-status
    name: status
    category: "@cat-column"
    parent: "@tbl-orders"
    order: 4
    attributes:
      sqlType: order_status
      defaultValue: "'new'"
      note: new, paid, sent, cancelled
  - kind: entity
    id: col-orders-total-cents
    name: total_cents
    category: "@cat-column"
    parent: "@tbl-orders"
    order: 5
    attributes:
      sqlType: integer
      note: Sum of the lines at checkout
  - kind: entity
    id: col-orders-created-at
    name: created_at
    category: "@cat-column"
    parent: "@tbl-orders"
    order: 6
    attributes:
      sqlType: timestamptz
      defaultValue: now()
  - kind: entity
    id: tbl-order-items
    name: order_items
    category: "@cat-table"
    parent: "@db-market"
    attributes:
      purpose: Lines of an order
    order: 7
  - kind: entity
    id: col-order-items-order-id
    name: order_id
    category: "@cat-column"
    parent: "@tbl-order-items"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
    relations:
      - id: edge-7
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-orders-id"
        weight: 2
        attributes:
          onDelete: cascade
  - kind: entity
    id: col-order-items-product-id
    name: product_id
    category: "@cat-column"
    parent: "@tbl-order-items"
    order: 2
    attributes:
      sqlType: bigint
      primaryKey: true
    relations:
      - id: edge-8
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-products-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-order-items-quantity
    name: quantity
    category: "@cat-column"
    parent: "@tbl-order-items"
    order: 3
    attributes:
      sqlType: integer
      note: "Check: above zero"
  - kind: entity
    id: col-order-items-unit-cents
    name: unit_cents
    category: "@cat-column"
    parent: "@tbl-order-items"
    order: 4
    attributes:
      sqlType: integer
      note: Copied, so a later price change is safe
  - kind: entity
    id: tbl-payments
    name: payments
    category: "@cat-table"
    parent: "@db-market"
    attributes:
      purpose: Money received or returned
    order: 8
  - kind: entity
    id: col-payments-id
    name: id
    category: "@cat-column"
    parent: "@tbl-payments"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
      defaultValue: identity
  - kind: entity
    id: col-payments-order-id
    name: order_id
    category: "@cat-column"
    parent: "@tbl-payments"
    order: 2
    attributes:
      sqlType: bigint
    relations:
      - id: edge-9
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-orders-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-payments-provider-ref
    name: provider_ref
    category: "@cat-column"
    parent: "@tbl-payments"
    order: 3
    attributes:
      sqlType: text
      note: Unique per provider
  - kind: entity
    id: col-payments-amount-cents
    name: amount_cents
    category: "@cat-column"
    parent: "@tbl-payments"
    order: 4
    attributes:
      sqlType: integer
      note: Negative for a refund
  - kind: entity
    id: col-payments-paid-at
    name: paid_at
    category: "@cat-column"
    parent: "@tbl-payments"
    order: 5
    attributes:
      sqlType: timestamptz
      nullable: true
  - kind: entity
    id: rule-stock
    name: Reserved never exceeds stock
    category: "@cat-rule"
    description: Two buyers cannot reserve the last item.
    attributes:
      kind: check
      expression: reserved between 0 and on_hand
    relations:
      - id: edge-10
        type: "@rel-guards"
        target:
          project: "@project"
          id: "@tbl-stock"
        weight: 2
        attributes: {}
  - kind: entity
    id: rule-email
    name: One account per email
    category: "@cat-rule"
    attributes:
      kind: unique
      expression: unique (lower(email))
    relations:
      - id: edge-11
        type: "@rel-guards"
        target:
          project: "@project"
          id: "@col-customers-email"
        weight: 2
        attributes: {}
  - kind: entity
    id: rule-price
    name: The price is copied at checkout
    category: "@cat-rule"
    description: Old orders keep the price the customer saw.
    attributes:
      kind: convention
      expression: order_items.unit_cents = products.price_cents
    relations:
      - id: edge-12
        type: "@rel-guards"
        target:
          project: "@project"
          id: "@col-order-items-unit-cents"
        weight: 2
        attributes: {}
  - kind: entity
    id: mig-status
    name: Order status as an enum
    category: "@cat-migration"
    order: 1
    attributes:
      state: applied
      starts: 2026-02-02
      ends: 2026-02-04
      risk: Short lock on orders
    relations:
      - id: edge-13
        type: "@rel-changes"
        target:
          project: "@project"
          id: "@tbl-orders"
        weight: 2
        attributes: {}
  - kind: entity
    id: mig-reserve
    name: Stock reservations
    category: "@cat-migration"
    order: 2
    mark: flag
    attributes:
      state: testing
      starts: 2026-02-16
      ends: 2026-02-27
      risk: Backfill takes ten minutes
    relations:
      - id: edge-14
        type: "@rel-changes"
        target:
          project: "@project"
          id: "@tbl-stock"
        weight: 3
        attributes: {}
      - id: edge-15
        type: "@rel-changes"
        target:
          project: "@project"
          id: "@tbl-orders"
        weight: 2
        attributes: {}
    body: Adds `stock.reserved` and fills it from unpaid orders. The rule **Reserved never exceeds stock** is switched on after the backfill.
  - kind: entity
    id: mig-archive
    name: Archive old payments
    category: "@cat-migration"
    order: 3
    attributes:
      state: planned
      starts: 2026-03-09
      ends: 2026-03-13
      risk: None, copy first
    relations:
      - id: edge-16
        type: "@rel-changes"
        target:
          project: "@project"
          id: "@tbl-payments"
        weight: 2
        attributes: {}
  - kind: sheet
    id: sheet-schema
    name: Schema
    order: 1
    view:
      layout: manual
      mode: graph
    placements:
      - id: place-1
        ref:
          project: "@project"
          id: "@tbl-customers"
        x: 0
        y: 0
      - id: place-2
        ref:
          project: "@project"
          id: "@tbl-addresses"
        x: 0
        y: 330
      - id: place-3
        ref:
          project: "@project"
          id: "@tbl-orders"
        x: 430
        y: 120
      - id: place-4
        ref:
          project: "@project"
          id: "@tbl-payments"
        x: 430
        y: 520
      - id: place-5
        ref:
          project: "@project"
          id: "@tbl-order-items"
        x: 860
        y: 120
      - id: place-6
        ref:
          project: "@project"
          id: "@tbl-products"
        x: 1290
        y: 0
      - id: place-7
        ref:
          project: "@project"
          id: "@tbl-categories"
        x: 1290
        y: 400
      - id: place-8
        ref:
          project: "@project"
          id: "@tbl-stock"
        x: 860
        y: 460
    links: []
---
Tables with columns and keys, business rules and migrations on a calendar.