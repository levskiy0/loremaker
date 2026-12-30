---
lore: 2
kind: template
id: software
name: Software project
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
  - kind: type
    id: type-parameter
    name: Parameter
    attributes:
      - key: name
        name: Name
        type: text
        required: true
      - key: in
        name: In
        type: enum
        options:
          - key: path
            name: Path
          - key: query
            name: Query
          - key: header
            name: Header
          - key: cookie
            name: Cookie
        default: query
      - key: type
        name: Type
        type: text
        default: string
      - key: required
        name: Required
        type: boolean
        default: false
      - key: description
        name: Description
        type: text
  - kind: type
    id: type-body-field
    name: Body field
    attributes:
      - key: name
        name: Name
        type: text
        required: true
      - key: type
        name: Type
        type: text
        default: string
      - key: required
        name: Required
        type: boolean
        default: false
      - key: description
        name: Description
        type: text
  - kind: type
    id: type-request
    name: Request body
    attributes:
      - key: contentType
        name: Content type
        type: text
        default: application/json
      - key: fields
        name: Fields
        type: list
        items: "@type-body-field"
      - key: example
        name: Example
        type: text
  - kind: type
    id: type-response
    name: Response
    attributes:
      - key: status
        name: Status
        type: integer
        required: true
        min: 100
        max: 599
      - key: title
        name: Title
        type: text
      - key: headers
        name: Headers
        type: text
      - key: fields
        name: Fields
        type: list
        items: "@type-body-field"
      - key: example
        name: Example
        type: text
  - kind: category
    id: cat-endpoint
    name: API methods
    color: "#7bc5f6"
    shape: square
    symbol: braces
    attributes:
      - key: method
        name: Method
        type: enum
        options:
          - key: GET
            name: GET
          - key: POST
            name: POST
          - key: PUT
            name: PUT
          - key: PATCH
            name: PATCH
          - key: DELETE
            name: DELETE
          - key: HEAD
            name: HEAD
          - key: OPTIONS
            name: OPTIONS
        default: GET
      - key: path
        name: Path
        type: text
      - key: auth
        name: Authorization
        type: text
      - key: parameters
        name: Parameters
        type: list
        items: "@type-parameter"
      - key: request
        name: Request body
        type: "@type-request"
      - key: responses
        name: Responses
        type: list
        items: "@type-response"
    presentation:
      kind: endpoint
      method: method
      path: path
      auth: auth
      parameters: parameters
      request: request
      responses: responses
  - kind: category
    id: cat-service
    name: Services
    color: "#96aaff"
    shape: hexagon
    symbol: server
    attributes:
      - key: runtime
        name: Runtime
        type: text
      - key: owner
        name: Owner
        type: text
      - key: repository
        name: Repository
        type: text
      - key: replicas
        name: Replicas
        type: integer
        min: 0
      - key: state
        name: State
        type: enum
        options:
          - key: live
            name: Live
          - key: beta
            name: Beta
          - key: planned
            name: Planned
          - key: retired
            name: Retired
        default: live
    presentation:
      kind: profile
      subtitle: runtime
      status: state
      facts:
        - owner
        - replicas
        - repository
  - kind: category
    id: cat-screen
    name: Screens
    color: "#c9a5f2"
    shape: square
    symbol: monitor
    attributes:
      - key: route
        name: Route
        type: text
    presentation:
      kind: profile
      subtitle: route
      facts: []
  - kind: category
    id: cat-infrastructure
    name: Infrastructure
    color: "#e9b872"
    shape: diamond
    symbol: cloud
    attributes:
      - key: product
        name: Product
        type: text
      - key: region
        name: Region
        type: text
      - key: size
        name: Size
        type: text
    presentation:
      kind: profile
      subtitle: product
      facts:
        - region
        - size
  - kind: category
    id: cat-pipeline
    name: Pipelines
    color: "#f2938c"
    shape: hexagon
    symbol: workflow
    allowedChildren:
      - "@cat-stage"
    attributes:
      - key: trigger
        name: Trigger
        type: text
    presentation:
      kind: process
      rows: "@cat-stage"
      noun: stage
      owner: runner
      time: minutes
      state: gate
      next: "@rel-next"
  - kind: category
    id: cat-stage
    name: Stages
    color: "#f5b0a9"
    symbol: bolt
    attributes:
      - key: runner
        name: Runner
        type: text
      - key: minutes
        name: Time
        type: integer
        unit: min
        min: 0
      - key: gate
        name: Gate
        type: enum
        options:
          - key: automatic
            name: Automatic
          - key: approval
            name: Approval
          - key: on-failure
            name: On failure
        default: automatic
      - key: command
        name: Command
        type: text
  - kind: relation
    id: rel-calls
    name: calls
    source:
      - "@cat-service"
      - "@cat-screen"
      - "@cat-endpoint"
    target:
      - "@cat-service"
      - "@cat-endpoint"
    attributes:
      - key: why
        name: Why
        type: text
  - kind: relation
    id: rel-reads
    name: reads
    source:
      - "@cat-service"
      - "@cat-endpoint"
    target:
      - "@cat-table"
      - "@cat-column"
      - "@cat-database"
    attributes: []
  - kind: relation
    id: rel-writes
    name: writes
    source:
      - "@cat-service"
      - "@cat-endpoint"
    target:
      - "@cat-table"
      - "@cat-column"
      - "@cat-database"
    attributes: []
  - kind: relation
    id: rel-runs-on
    name: runs on
    source:
      - "@cat-service"
      - "@cat-database"
    target: "@cat-infrastructure"
    attributes: []
  - kind: relation
    id: rel-deploys
    name: deploys
    source:
      - "@cat-pipeline"
      - "@cat-stage"
    target:
      - "@cat-service"
      - "@cat-infrastructure"
    attributes: []
  - kind: relation
    id: rel-routes
    name: routes to
    source: "@cat-infrastructure"
    target: "@cat-service"
    attributes: []
  - kind: relation
    id: rel-next
    name: continues to
    source: "@cat-stage"
    target: "@cat-stage"
    attributes:
      - key: when
        name: When
        type: text
samples:
  - kind: entity
    id: scr-checkout
    name: Checkout
    category: "@cat-screen"
    attributes:
      route: /checkout
    relations:
      - id: edge-1
        type: "@rel-calls"
        target:
          project: "@project"
          id: "@api-create-booking"
        weight: 3
        attributes:
          why: Pay and reserve
      - id: edge-2
        type: "@rel-calls"
        target:
          project: "@project"
          id: "@api-availability"
        weight: 2
        attributes:
          why: Seat map
    body: The passenger picks a seat and presses **Pay and reserve**. A `409` keeps the form filled and reloads the seat map.
  - kind: entity
    id: scr-my-trips
    name: My trips
    category: "@cat-screen"
    description: Shows one booking and lets the passenger cancel it before boarding.
    attributes:
      route: /trips/:id
    relations:
      - id: edge-3
        type: "@rel-calls"
        target:
          project: "@project"
          id: "@api-read-booking"
        weight: 2
        attributes:
          why: Trip details
      - id: edge-4
        type: "@rel-calls"
        target:
          project: "@project"
          id: "@api-cancel-booking"
        weight: 2
        attributes:
          why: Cancel button
  - kind: entity
    id: svc-booking
    name: Booking API
    category: "@cat-service"
    description: Checks availability, reserves a seat and manages a passenger's booking.
    attributes:
      runtime: Node.js 22
      owner: Core team
      repository: ferry/booking-api
      replicas: 3
    relations:
      - id: edge-5
        type: "@rel-calls"
        target:
          project: "@project"
          id: "@svc-capacity"
        weight: 3
        attributes:
          why: Recheck the seat
      - id: edge-6
        type: "@rel-calls"
        target:
          project: "@project"
          id: "@svc-notifier"
        weight: 2
        attributes:
          why: Send the ticket
      - id: edge-7
        type: "@rel-writes"
        target:
          project: "@project"
          id: "@tbl-bookings"
        weight: 3
        attributes: {}
      - id: edge-8
        type: "@rel-runs-on"
        target:
          project: "@project"
          id: "@inf-cluster"
        weight: 2
        attributes: {}
    body: |-
      ## Boundaries

      The API owns bookings. It never edits sailings, which come from the timetable import. Payment data stays with the provider: only the payment reference is stored.

      ## Failure behaviour

      A timeout from Capacity returns `503`. A repeated `Idempotency-Key` returns the first result instead of charging twice.

      <!-- document: Runbook -->

      1. Look at the error rate of **Create booking** first. Everything else follows it.
      2. If Capacity does not answer, bookings stop by design. Restart Capacity, not this service.
      3. Roll back with the last stage of the release pipeline.

      <!-- document: Decision: seats are checked twice -->

      The screen shows seats that may be a minute old. The API asks Capacity again before it takes a booking, so two people never pay for the same seat.
  - kind: entity
    id: svc-capacity
    name: Capacity
    category: "@cat-service"
    description: "Answers one question: is this seat free on this sailing right now?"
    attributes:
      runtime: Go 1.24
      owner: Core team
      repository: ferry/capacity
      replicas: 2
    relations:
      - id: edge-9
        type: "@rel-reads"
        target:
          project: "@project"
          id: "@tbl-seats"
        weight: 3
        attributes: {}
      - id: edge-10
        type: "@rel-runs-on"
        target:
          project: "@project"
          id: "@inf-cluster"
        weight: 2
        attributes: {}
  - kind: entity
    id: svc-notifier
    name: Notifier
    category: "@cat-service"
    description: Sends tickets and delay notices by email. Losing it never blocks a booking.
    attributes:
      runtime: Node.js 22
      owner: Growth team
      repository: ferry/notifier
      replicas: 1
      state: beta
    relations:
      - id: edge-11
        type: "@rel-reads"
        target:
          project: "@project"
          id: "@tbl-passengers"
        weight: 2
        attributes: {}
      - id: edge-12
        type: "@rel-runs-on"
        target:
          project: "@project"
          id: "@inf-cluster"
        weight: 2
        attributes: {}
  - kind: entity
    id: api-availability
    name: Check availability
    category: "@cat-endpoint"
    description: Lists open seats on a sailing. Availability can change before checkout.
    parent: "@svc-booking"
    order: 1
    attributes:
      method: GET
      path: /sailings/{sailingId}/availability
      auth: Bearer · bookings:read
      parameters:
        - name: sailingId
          in: path
          type: string
          required: true
          description: Sailing identifier, for example sl_82
        - name: deck
          in: query
          type: integer
          required: false
          description: Limit the answer to one deck
      responses:
        - status: 200
          title: OK
          fields:
            - name: sailingId
              type: string
              required: true
              description: Same as the path
            - name: available
              type: integer
              required: true
              description: Free seats
            - name: seats
              type: string[]
              required: true
              description: Seat numbers
          example: |-
            {
              "sailingId": "sl_82",
              "available": 2,
              "seats": [
                "12A",
                "12B"
              ]
            }
        - status: 401
          title: Unauthorized
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "UNAUTHORIZED",
              "message": "Provide a valid access token."
            }
        - status: 404
          title: Not found
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "SAILING_NOT_FOUND",
              "message": "No sailing matches sl_82."
            }
    relations:
      - id: edge-13
        type: "@rel-calls"
        target:
          project: "@project"
          id: "@svc-capacity"
        weight: 2
        attributes:
          why: Free seats
      - id: edge-14
        type: "@rel-reads"
        target:
          project: "@project"
          id: "@col-sailings-id"
        weight: 2
        attributes: {}
  - kind: entity
    id: api-create-booking
    name: Create booking
    category: "@cat-endpoint"
    description: Reserves one seat for the signed-in passenger and charges the card. Reuse the same key when retrying an identical request.
    parent: "@svc-booking"
    order: 2
    attributes:
      method: POST
      path: /bookings
      auth: Bearer · bookings:write
      parameters:
        - name: Idempotency-Key
          in: header
          type: uuid
          required: true
          description: One key per attempt. Repeat it to get the first result
      request:
        contentType: application/json
        fields:
          - name: sailingId
            type: string
            required: true
            description: Sailing to book
          - name: seat
            type: string
            required: true
            description: Seat from the availability response
          - name: paymentToken
            type: string
            required: true
            description: One-time token from the payment form
        example: |-
          {
            "sailingId": "sl_82",
            "seat": "12A",
            "paymentToken": "tok_demo"
          }
      responses:
        - status: 201
          title: Created
          headers: "Location: /bookings/bk_204"
          fields:
            - name: bookingId
              type: string
              required: true
              description: Booking number
            - name: sailingId
              type: string
              required: true
              description: Sailing the seat belongs to
            - name: seat
              type: string
              required: true
              description: Deck row and letter
            - name: status
              type: '"confirmed" | "cancelled"'
              required: true
              description: Current state
            - name: total
              type: Money
              required: true
              description: Amount charged
          example: |-
            {
              "bookingId": "bk_204",
              "sailingId": "sl_82",
              "seat": "12A",
              "status": "confirmed",
              "total": {
                "amount": "42.50",
                "currency": "EUR"
              }
            }
        - status: 400
          title: Bad request
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "MISSING_FIELD",
              "message": "seat is required."
            }
        - status: 401
          title: Unauthorized
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "UNAUTHORIZED",
              "message": "Provide a valid access token."
            }
        - status: 409
          title: Conflict
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "SEAT_TAKEN",
              "message": "Seat 12A is no longer available. Choose another seat."
            }
    relations:
      - id: edge-15
        type: "@rel-calls"
        target:
          project: "@project"
          id: "@svc-capacity"
        weight: 3
        attributes:
          why: Recheck the seat
      - id: edge-16
        type: "@rel-writes"
        target:
          project: "@project"
          id: "@col-bookings-passenger-id"
        weight: 2
        attributes: {}
      - id: edge-17
        type: "@rel-writes"
        target:
          project: "@project"
          id: "@col-bookings-seat-id"
        weight: 2
        attributes: {}
  - kind: entity
    id: api-read-booking
    name: Get booking
    category: "@cat-endpoint"
    description: Looks up the booking and its current seat.
    parent: "@svc-booking"
    order: 3
    attributes:
      method: GET
      path: /bookings/{bookingId}
      auth: Bearer · bookings:read
      parameters:
        - name: bookingId
          in: path
          type: string
          required: true
          description: Booking number returned by POST /bookings
      responses:
        - status: 200
          title: OK
          fields:
            - name: bookingId
              type: string
              required: true
              description: Booking number
            - name: sailingId
              type: string
              required: true
              description: Sailing the seat belongs to
            - name: seat
              type: string
              required: true
              description: Deck row and letter
            - name: status
              type: '"confirmed" | "cancelled"'
              required: true
              description: Current state
            - name: total
              type: Money
              required: true
              description: Amount charged
          example: |-
            {
              "bookingId": "bk_204",
              "sailingId": "sl_82",
              "seat": "12A",
              "status": "confirmed",
              "total": {
                "amount": "42.50",
                "currency": "EUR"
              }
            }
        - status: 401
          title: Unauthorized
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "UNAUTHORIZED",
              "message": "Provide a valid access token."
            }
        - status: 404
          title: Not found
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "BOOKING_NOT_FOUND",
              "message": "No booking matches bk_204."
            }
    relations:
      - id: edge-18
        type: "@rel-reads"
        target:
          project: "@project"
          id: "@col-bookings-id"
        weight: 2
        attributes: {}
  - kind: entity
    id: api-cancel-booking
    name: Cancel booking
    category: "@cat-endpoint"
    description: Releases the seat before boarding. Repeating a successful cancellation returns 204 again.
    parent: "@svc-booking"
    order: 4
    attributes:
      method: DELETE
      path: /bookings/{bookingId}
      auth: Bearer · bookings:write
      parameters:
        - name: bookingId
          in: path
          type: string
          required: true
          description: Booking to cancel
      responses:
        - status: 204
          title: No content
        - status: 401
          title: Unauthorized
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "UNAUTHORIZED",
              "message": "Provide a valid access token."
            }
        - status: 404
          title: Not found
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "BOOKING_NOT_FOUND",
              "message": "No booking matches bk_204."
            }
        - status: 409
          title: Conflict
          fields:
            - name: code
              type: string
              required: true
              description: Stable machine-readable code
            - name: message
              type: string
              required: true
              description: Text safe to show to the passenger
          example: |-
            {
              "code": "BOARDING_STARTED",
              "message": "Cancellation closed when boarding began."
            }
    relations:
      - id: edge-19
        type: "@rel-writes"
        target:
          project: "@project"
          id: "@col-bookings-status"
        weight: 2
        attributes: {}
  - kind: entity
    id: api-health
    name: Health check
    category: "@cat-endpoint"
    description: Used by the load balancer. The response format is not documented yet.
    parent: "@svc-booking"
    order: 5
    attributes:
      method: GET
      path: /healthz
      parameters: []
      responses:
        - status: 200
          title: OK
  - kind: entity
    id: db-bookings
    name: Bookings DB
    category: "@cat-database"
    description: One schema, five tables. Every table except the timetable import is written only by Booking API.
    attributes:
      engine: PostgreSQL 17
      host: bookings.internal
    relations:
      - id: edge-20
        type: "@rel-runs-on"
        target:
          project: "@project"
          id: "@inf-database"
        weight: 2
        attributes: {}
  - kind: entity
    id: tbl-passengers
    name: passengers
    category: "@cat-table"
    parent: "@db-bookings"
    attributes:
      purpose: One row per registered passenger
  - kind: entity
    id: col-passengers-id
    name: id
    category: "@cat-column"
    parent: "@tbl-passengers"
    order: 1
    attributes:
      sqlType: uuid
      primaryKey: true
      defaultValue: gen_random_uuid()
  - kind: entity
    id: col-passengers-email
    name: email
    category: "@cat-column"
    parent: "@tbl-passengers"
    order: 2
    attributes:
      sqlType: text
      note: Unique, lower case
  - kind: entity
    id: col-passengers-full-name
    name: full_name
    category: "@cat-column"
    parent: "@tbl-passengers"
    order: 3
    attributes:
      sqlType: text
  - kind: entity
    id: col-passengers-created-at
    name: created_at
    category: "@cat-column"
    parent: "@tbl-passengers"
    order: 4
    attributes:
      sqlType: timestamptz
      defaultValue: now()
  - kind: entity
    id: tbl-vessels
    name: vessels
    category: "@cat-table"
    parent: "@db-bookings"
    attributes:
      purpose: Ships that can serve a sailing
  - kind: entity
    id: col-vessels-id
    name: id
    category: "@cat-column"
    parent: "@tbl-vessels"
    order: 1
    attributes:
      sqlType: text
      primaryKey: true
  - kind: entity
    id: col-vessels-name
    name: name
    category: "@cat-column"
    parent: "@tbl-vessels"
    order: 2
    attributes:
      sqlType: text
  - kind: entity
    id: col-vessels-capacity
    name: capacity
    category: "@cat-column"
    parent: "@tbl-vessels"
    order: 3
    attributes:
      sqlType: integer
      note: Passenger seats
  - kind: entity
    id: tbl-sailings
    name: sailings
    category: "@cat-table"
    parent: "@db-bookings"
    attributes:
      purpose: Scheduled crossings from the timetable import
  - kind: entity
    id: col-sailings-id
    name: id
    category: "@cat-column"
    parent: "@tbl-sailings"
    order: 1
    attributes:
      sqlType: text
      primaryKey: true
  - kind: entity
    id: col-sailings-vessel-id
    name: vessel_id
    category: "@cat-column"
    parent: "@tbl-sailings"
    order: 2
    attributes:
      sqlType: text
    relations:
      - id: edge-21
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-vessels-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-sailings-departs-at
    name: departs_at
    category: "@cat-column"
    parent: "@tbl-sailings"
    order: 3
    attributes:
      sqlType: timestamptz
  - kind: entity
    id: col-sailings-origin
    name: origin
    category: "@cat-column"
    parent: "@tbl-sailings"
    order: 4
    attributes:
      sqlType: char(3)
      note: Port code
  - kind: entity
    id: col-sailings-destination
    name: destination
    category: "@cat-column"
    parent: "@tbl-sailings"
    order: 5
    attributes:
      sqlType: char(3)
  - kind: entity
    id: tbl-seats
    name: seats
    category: "@cat-table"
    parent: "@db-bookings"
    attributes:
      purpose: Seat map of a vessel
  - kind: entity
    id: col-seats-id
    name: id
    category: "@cat-column"
    parent: "@tbl-seats"
    order: 1
    attributes:
      sqlType: bigint
      primaryKey: true
  - kind: entity
    id: col-seats-vessel-id
    name: vessel_id
    category: "@cat-column"
    parent: "@tbl-seats"
    order: 2
    attributes:
      sqlType: text
    relations:
      - id: edge-22
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-vessels-id"
        weight: 2
        attributes:
          onDelete: cascade
  - kind: entity
    id: col-seats-label
    name: label
    category: "@cat-column"
    parent: "@tbl-seats"
    order: 3
    attributes:
      sqlType: varchar(4)
      note: For example 12A
  - kind: entity
    id: col-seats-deck
    name: deck
    category: "@cat-column"
    parent: "@tbl-seats"
    order: 4
    attributes:
      sqlType: smallint
  - kind: entity
    id: tbl-bookings
    name: bookings
    category: "@cat-table"
    parent: "@db-bookings"
    attributes:
      purpose: One reserved seat
    body: The unique index on `(sailing_id, seat_id)` where `status = 'confirmed'` decides who gets the seat. The API turns its violation into `409 SEAT_TAKEN`.
  - kind: entity
    id: col-bookings-id
    name: id
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 1
    attributes:
      sqlType: text
      primaryKey: true
  - kind: entity
    id: col-bookings-passenger-id
    name: passenger_id
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 2
    attributes:
      sqlType: uuid
    relations:
      - id: edge-23
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-passengers-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-bookings-sailing-id
    name: sailing_id
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 3
    attributes:
      sqlType: text
    relations:
      - id: edge-24
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-sailings-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-bookings-seat-id
    name: seat_id
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 4
    attributes:
      sqlType: bigint
    relations:
      - id: edge-25
        type: "@rel-references"
        target:
          project: "@project"
          id: "@col-seats-id"
        weight: 2
        attributes:
          onDelete: restrict
  - kind: entity
    id: col-bookings-status
    name: status
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 5
    attributes:
      sqlType: text
      defaultValue: "'confirmed'"
  - kind: entity
    id: col-bookings-total
    name: total
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 6
    attributes:
      sqlType: numeric(10,2)
  - kind: entity
    id: col-bookings-payment-ref
    name: payment_ref
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 7
    attributes:
      sqlType: text
      nullable: true
      note: Reference at the payment provider
  - kind: entity
    id: col-bookings-idempotency-key
    name: idempotency_key
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 8
    attributes:
      sqlType: uuid
      note: Unique per passenger
  - kind: entity
    id: col-bookings-created-at
    name: created_at
    category: "@cat-column"
    parent: "@tbl-bookings"
    order: 9
    attributes:
      sqlType: timestamptz
      defaultValue: now()
  - kind: entity
    id: inf-region
    name: Production
    category: "@cat-infrastructure"
    description: Everything a passenger touches. Staging mirrors it with one replica of each service.
    attributes:
      product: Cloud project
      region: eu-north
      size: 1 region
  - kind: entity
    id: inf-balancer
    name: Load balancer
    category: "@cat-infrastructure"
    parent: "@inf-region"
    order: 1
    attributes:
      product: HTTPS balancer
      region: eu-north
      size: 1 address
    relations:
      - id: edge-26
        type: "@rel-routes"
        target:
          project: "@project"
          id: "@svc-booking"
        weight: 3
        attributes: {}
  - kind: entity
    id: inf-cluster
    name: App cluster
    category: "@cat-infrastructure"
    parent: "@inf-region"
    order: 2
    attributes:
      product: Kubernetes
      region: eu-north
      size: 3 nodes · 4 vCPU
  - kind: entity
    id: inf-database
    name: Database server
    category: "@cat-infrastructure"
    parent: "@inf-region"
    order: 3
    attributes:
      product: Managed PostgreSQL
      region: eu-north
      size: 2 vCPU · 8 GB · 1 standby
  - kind: entity
    id: pipe-release
    name: Release pipeline
    category: "@cat-pipeline"
    description: A change reaches passengers in about twenty minutes.
    attributes:
      trigger: Merge to main
    relations:
      - id: edge-27
        type: "@rel-deploys"
        target:
          project: "@project"
          id: "@svc-booking"
        weight: 2
        attributes: {}
    body: |-
      ## When a release fails

      The smoke test runs against one canary replica. If it fails, **Roll back** returns the previous image. Database migrations only add columns, so the old image keeps working.
  - kind: entity
    id: stage-build
    name: Build and test
    category: "@cat-stage"
    parent: "@pipe-release"
    order: 1
    attributes:
      runner: Linux runner
      minutes: 6
      gate: automatic
    relations:
      - id: edge-28
        type: "@rel-next"
        target:
          project: "@project"
          id: "@stage-test"
        weight: 2
        attributes:
          when: Green
  - kind: entity
    id: stage-test
    name: Contract test
    category: "@cat-stage"
    parent: "@pipe-release"
    order: 2
    attributes:
      runner: Linux runner
      minutes: 3
      gate: automatic
    relations:
      - id: edge-29
        type: "@rel-next"
        target:
          project: "@project"
          id: "@stage-staging"
        weight: 2
        attributes:
          when: Contract matches
  - kind: entity
    id: stage-staging
    name: Deploy to staging
    category: "@cat-stage"
    parent: "@pipe-release"
    order: 3
    attributes:
      runner: Deploy runner
      minutes: 4
      gate: automatic
    relations:
      - id: edge-30
        type: "@rel-next"
        target:
          project: "@project"
          id: "@stage-approve"
        weight: 2
        attributes:
          when: Healthy for 2 minutes
  - kind: entity
    id: stage-approve
    name: Approve release
    category: "@cat-stage"
    parent: "@pipe-release"
    order: 4
    attributes:
      runner: On-call engineer
      minutes: 5
      gate: approval
    relations:
      - id: edge-31
        type: "@rel-next"
        target:
          project: "@project"
          id: "@stage-production"
        weight: 2
        attributes:
          when: Approved
  - kind: entity
    id: stage-production
    name: Deploy to production
    category: "@cat-stage"
    parent: "@pipe-release"
    order: 5
    attributes:
      runner: Deploy runner
      minutes: 4
      gate: automatic
    relations:
      - id: edge-32
        type: "@rel-next"
        target:
          project: "@project"
          id: "@stage-rollback"
        weight: 2
        attributes:
          when: Smoke test fails
  - kind: entity
    id: stage-rollback
    name: Roll back
    category: "@cat-stage"
    parent: "@pipe-release"
    order: 6
    attributes:
      runner: Deploy runner
      minutes: 2
      gate: on-failure
---
Services, API methods with their answers, databases, screens, infrastructure and a pipeline.