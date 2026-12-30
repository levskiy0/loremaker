---
lore: 2
kind: template
id: company
name: Small company
requires:
  - scenarios
documents:
  - kind: category
    id: cat-position
    name: Staffing table
    color: "#c9a5f2"
    shape: square
    symbol: briefcase-business
    attributes:
      - key: department
        name: Department
        type: enum
        options:
          - key: management
            name: Management
          - key: finance
            name: Finance
          - key: studio
            name: Studio
          - key: office
            name: Office
      - key: salary
        name: Monthly salary
        type: decimal
        precision: 2
        unit: EUR
        min: "0"
      - key: since
        name: Approved
        type: date
      - key: duties
        name: Duties
        type: text
    presentation:
      kind: profile
      subtitle: department
      facts:
        - salary
        - since
  - kind: category
    id: cat-person
    name: People
    color: "#96aaff"
    symbol: users
    attributes:
      - key: position
        name: Position
        type: reference
        target: "@cat-position"
        required: true
      - key: manager
        name: Reports to
        type: reference
        target: "@cat-person"
      - key: started
        name: Started
        type: date
      - key: days
        name: Holiday left
        type: integer
        unit: days
        min: 0
      - key: photo
        name: Photo
        type: image
    presentation:
      kind: profile
      subtitle: position
      facts:
        - manager
        - started
        - days
  - kind: category
    id: cat-account
    name: Chart of accounts
    color: "#73cdb5"
    shape: square
    symbol: landmark
    attributes:
      - key: code
        name: Code
        type: text
        required: true
      - key: type
        name: Type
        type: enum
        options:
          - key: asset
            name: Asset
          - key: liability
            name: Liability
          - key: equity
            name: Equity
          - key: income
            name: Income
          - key: expense
            name: Expense
    presentation:
      kind: profile
      subtitle: code
      status: type
      facts: []
  - kind: category
    id: cat-entry
    name: Ledger
    color: "#80d6ad"
    shape: square
    symbol: book-open
    attributes:
      - key: date
        name: Date
        type: date
        required: true
      - key: debit
        name: Debit
        type: reference
        target: "@cat-account"
        required: true
      - key: credit
        name: Credit
        type: reference
        target: "@cat-account"
        required: true
      - key: amount
        name: Amount
        type: decimal
        precision: 2
        unit: EUR
        min: "0"
        required: true
      - key: invoice
        name: Invoice
        type: reference
        target: "@cat-invoice"
  - kind: category
    id: cat-supplier
    name: Suppliers
    color: "#e9b872"
    symbol: store
    attributes:
      - key: provides
        name: Provides
        type: text
      - key: terms
        name: Terms
        type: text
    presentation:
      kind: profile
      subtitle: provides
      facts:
        - terms
  - kind: type
    id: type-line
    name: Invoice line
    attributes:
      - key: item
        name: Item
        type: text
        required: true
      - key: quantity
        name: Quantity
        type: integer
        min: 1
      - key: price
        name: Price
        type: decimal
        precision: 2
  - kind: category
    id: cat-invoice
    name: Supplier invoices
    color: "#f2938c"
    shape: square
    symbol: receipt-text
    attributes:
      - key: number
        name: Number
        type: text
        required: true
      - key: supplier
        name: Supplier
        type: reference
        target: "@cat-supplier"
      - key: issued
        name: Issued
        type: date
      - key: due
        name: Due
        type: date
      - key: state
        name: Status
        type: enum
        options:
          - key: draft
            name: Draft
          - key: waiting
            name: Waiting
          - key: approved
            name: Approved
          - key: paid
            name: Paid
          - key: rejected
            name: Rejected
        default: draft
      - key: total
        name: Total
        type: decimal
        precision: 2
        unit: EUR
        min: "0"
      - key: lines
        name: Lines
        type: list
        items: "@type-line"
      - key: scan
        name: Scan
        type: file
    presentation:
      kind: document
      number: number
      party: supplier
      issued: issued
      due: due
      status: state
      lines: lines
      columns:
        - key: item
          label: Item
        - key: quantity
          label: Quantity
        - key: price
          label: Price
      total:
        - quantity
        - price
  - kind: category
    id: cat-pay
    name: Payroll
    color: "#c0aaf8"
    symbol: calendar-days
    attributes:
      - key: from
        name: From
        type: date
      - key: to
        name: To
        type: date
      - key: total
        name: Total
        type: decimal
        precision: 2
        unit: EUR
        min: "0"
      - key: state
        name: Status
        type: enum
        options:
          - key: planned
            name: Planned
          - key: paid
            name: Paid
        default: planned
    presentation:
      kind: profile
      status: state
      facts:
        - from
        - to
        - total
  - kind: category
    id: cat-task
    name: Work
    color: "#77c8ef"
    symbol: list-checks
    attributes:
      - key: owner
        name: Owner
        type: reference
        target: "@cat-person"
      - key: stage
        name: Stage
        type: enum
        options:
          - key: next
            name: Next
          - key: doing
            name: Doing
          - key: review
            name: Review
          - key: done
            name: Done
        default: next
      - key: starts
        name: Starts
        type: date
      - key: ends
        name: Ends
        type: date
    presentation:
      kind: profile
      status: stage
      facts:
        - owner
        - starts
        - ends
  - kind: relation
    id: rel-reports
    name: reports to
    source: "@cat-person"
    target: "@cat-person"
    attributes: []
  - kind: relation
    id: rel-holds
    name: works as
    source: "@cat-person"
    target: "@cat-position"
    attributes: []
  - kind: category
    id: cat-process
    name: Processes
    role: scenario
    color: "#7f9bff"
    symbol: workflow
    allowedChildren:
      - "@cat-step"
    attributes:
      - key: summary
        name: Summary
        type: text
    presentation:
      kind: profile
      subtitle: summary
      facts: []
  - kind: category
    id: cat-step
    name: Steps
    role: step
    color: "#8f96ab"
    symbol: bolt
    attributes:
      - key: owner
        name: Who
        type: reference
        target: "@cat-position"
  - kind: relation
    id: rel-then
    name: Then
    role: transition
    source: "@cat-step"
    target: "@cat-step"
  - kind: sheet
    id: sheet-money
    name: Money
    order: 1
    view:
      layout: force
      mode: dashboard
      widgets:
        - id: waiting
          title: Waiting for a decision
          kind: approvals
          binding:
            category: "@cat-invoice"
          field: state
          pending:
            - waiting
          columns:
            - supplier
            - due
            - total
          decisions:
            approve: approved
            reject: rejected
          grid:
            x: 0
            y: 0
            w: 8
            h: 4
        - id: debts
          title: Approved, not paid
          kind: sum
          binding:
            category: "@cat-invoice"
          field: total
          predicate:
            op: eq
            field: state
            value: approved
          threshold:
            warn: 2000
            critical: 5000
          grid:
            x: 8
            y: 0
            w: 4
            h: 4
        - id: salaries
          title: Salaries per month
          kind: sum
          binding:
            category: "@cat-position"
          field: salary
          grid:
            x: 0
            y: 4
            w: 4
            h: 3
        - id: state
          title: Invoices by status
          kind: status
          binding:
            category: "@cat-invoice"
          group: state
          grid:
            x: 4
            y: 4
            w: 4
            h: 3
        - id: months
          title: Invoiced per month
          kind: trend
          binding:
            category: "@cat-invoice"
          date: issued
          interval: month
          field: total
          grid:
            x: 8
            y: 4
            w: 4
            h: 3
        - id: ledger
          title: Latest in the ledger
          kind: list
          binding:
            category: "@cat-entry"
          columns:
            - date
            - debit
            - credit
            - amount
          sort:
            field: date
            descending: true
          grid:
            x: 0
            y: 7
            w: 12
            h: 5
    placements: []
    links: []
  - kind: sheet
    id: sheet-work
    name: Work this month
    order: 3
    view:
      layout: manual
      mode: board
      category: "@cat-task"
      lanes: stage
    placements: []
    links: []
  - kind: sheet
    id: sheet-calendar
    name: Calendar
    order: 4
    view:
      layout: manual
      mode: timeline
      category: "@cat-task"
      start: starts
      end: ends
    placements: []
    links: []
samples:
  - kind: entity
    id: pos-director
    name: Director
    category: "@cat-position"
    order: 0
    attributes:
      department: management
      salary: "3600.00"
      since: 2025-01-01
      duties: Decides on spending above 1,000 EUR
  - kind: entity
    id: pos-accountant
    name: Accountant
    category: "@cat-position"
    order: 1
    attributes:
      department: finance
      salary: "2700.00"
      since: 2025-01-01
      duties: Ledger, payroll and payments
  - kind: entity
    id: pos-designer
    name: Designer
    category: "@cat-position"
    order: 2
    attributes:
      department: studio
      salary: "2800.00"
      since: 2025-01-01
      duties: Client design work
  - kind: entity
    id: pos-developer
    name: Developer
    category: "@cat-position"
    order: 3
    attributes:
      department: studio
      salary: "3100.00"
      since: 2025-01-01
      duties: Websites and internal tools
  - kind: entity
    id: pos-manager
    name: Office manager
    category: "@cat-position"
    order: 4
    attributes:
      department: office
      salary: "2100.00"
      since: 2025-01-01
      duties: Suppliers, invoices and the office
  - kind: entity
    id: per-vera
    name: Vera Lind
    category: "@cat-person"
    order: 0
    attributes:
      position:
        project: "@project"
        id: "@pos-director"
      started: 2021-03-01
      days: 18
    relations:
      - id: edge-1
        type: "@rel-holds"
        target:
          project: "@project"
          id: "@pos-director"
        weight: 2
        attributes: {}
  - kind: entity
    id: per-omar
    name: Omar Reyes
    category: "@cat-person"
    order: 1
    attributes:
      position:
        project: "@project"
        id: "@pos-accountant"
      manager:
        project: "@project"
        id: "@per-vera"
      started: 2022-06-13
      days: 12
    relations:
      - id: edge-2
        type: "@rel-holds"
        target:
          project: "@project"
          id: "@pos-accountant"
        weight: 2
        attributes: {}
      - id: edge-3
        type: "@rel-reports"
        target:
          project: "@project"
          id: "@per-vera"
        weight: 2
        attributes: {}
  - kind: entity
    id: per-june
    name: June Park
    category: "@cat-person"
    order: 2
    attributes:
      position:
        project: "@project"
        id: "@pos-designer"
      manager:
        project: "@project"
        id: "@per-vera"
      started: 2023-01-09
      days: 21
    relations:
      - id: edge-4
        type: "@rel-holds"
        target:
          project: "@project"
          id: "@pos-designer"
        weight: 2
        attributes: {}
      - id: edge-5
        type: "@rel-reports"
        target:
          project: "@project"
          id: "@per-vera"
        weight: 2
        attributes: {}
  - kind: entity
    id: per-tomas
    name: Tomas Novak
    category: "@cat-person"
    order: 3
    attributes:
      position:
        project: "@project"
        id: "@pos-developer"
      manager:
        project: "@project"
        id: "@per-vera"
      started: 2023-09-04
      days: 9
    relations:
      - id: edge-6
        type: "@rel-holds"
        target:
          project: "@project"
          id: "@pos-developer"
        weight: 2
        attributes: {}
      - id: edge-7
        type: "@rel-reports"
        target:
          project: "@project"
          id: "@per-vera"
        weight: 2
        attributes: {}
  - kind: entity
    id: per-elif
    name: Elif Kaya
    category: "@cat-person"
    order: 4
    attributes:
      position:
        project: "@project"
        id: "@pos-manager"
      manager:
        project: "@project"
        id: "@per-omar"
      started: 2024-02-19
      days: 15
    relations:
      - id: edge-8
        type: "@rel-holds"
        target:
          project: "@project"
          id: "@pos-manager"
        weight: 2
        attributes: {}
      - id: edge-9
        type: "@rel-reports"
        target:
          project: "@project"
          id: "@per-omar"
        weight: 2
        attributes: {}
  - kind: entity
    id: acc-bank
    name: Bank
    category: "@cat-account"
    order: 0
    attributes:
      code: "1000"
      type: asset
  - kind: entity
    id: acc-payables
    name: Supplier debts
    category: "@cat-account"
    order: 1
    attributes:
      code: "2000"
      type: liability
  - kind: entity
    id: acc-equity
    name: Owner capital
    category: "@cat-account"
    order: 2
    attributes:
      code: "3000"
      type: equity
  - kind: entity
    id: acc-sales
    name: Client income
    category: "@cat-account"
    order: 3
    attributes:
      code: "4000"
      type: income
  - kind: entity
    id: acc-salaries
    name: Salaries
    category: "@cat-account"
    order: 4
    attributes:
      code: "5000"
      type: expense
  - kind: entity
    id: acc-rent
    name: Rent
    category: "@cat-account"
    order: 5
    attributes:
      code: "5100"
      type: expense
  - kind: entity
    id: acc-hosting
    name: Hosting
    category: "@cat-account"
    order: 6
    attributes:
      code: "5200"
      type: expense
  - kind: entity
    id: acc-printing
    name: Printing
    category: "@cat-account"
    order: 7
    attributes:
      code: "5300"
      type: expense
  - kind: entity
    id: sup-harbour
    name: Harbour Offices
    category: "@cat-supplier"
    attributes:
      provides: Studio space
      terms: Pay within 7 days
  - kind: entity
    id: sup-cloudbank
    name: Cloudbank Hosting
    category: "@cat-supplier"
    attributes:
      provides: Servers and email
      terms: Pay within 14 days
  - kind: entity
    id: sup-papertrail
    name: Papertrail Print
    category: "@cat-supplier"
    attributes:
      provides: Posters and cards
      terms: Pay within 30 days
  - kind: entity
    id: inv-101
    name: Invoice 101
    category: "@cat-invoice"
    order: 0
    attributes:
      number: S-101
      supplier:
        project: "@project"
        id: "@sup-harbour"
      issued: 2026-01-02
      due: 2026-01-09
      state: paid
      total: "1200.00"
      lines:
        - item: Studio rent, January
          quantity: 1
          price: "1200.00"
  - kind: entity
    id: inv-102
    name: Invoice 102
    category: "@cat-invoice"
    order: 1
    attributes:
      number: S-102
      supplier:
        project: "@project"
        id: "@sup-cloudbank"
      issued: 2026-01-12
      due: 2026-01-26
      state: paid
      total: "184.50"
      lines:
        - item: Server
          quantity: 3
          price: "49.50"
        - item: Mailboxes
          quantity: 6
          price: "6.00"
  - kind: entity
    id: inv-103
    name: Invoice 103
    category: "@cat-invoice"
    order: 2
    attributes:
      number: S-103
      supplier:
        project: "@project"
        id: "@sup-harbour"
      issued: 2026-02-02
      due: 2026-02-09
      state: paid
      total: "1200.00"
      lines:
        - item: Studio rent, February
          quantity: 1
          price: "1200.00"
  - kind: entity
    id: inv-104
    name: Invoice 104
    category: "@cat-invoice"
    order: 3
    attributes:
      number: S-104
      supplier:
        project: "@project"
        id: "@sup-papertrail"
      issued: 2026-02-10
      due: 2026-03-12
      state: approved
      total: "342.80"
      lines:
        - item: Posters A2
          quantity: 40
          price: "7.50"
        - item: Business cards, box
          quantity: 4
          price: "10.70"
  - kind: entity
    id: inv-105
    name: Invoice 105
    category: "@cat-invoice"
    order: 4
    attributes:
      number: S-105
      supplier:
        project: "@project"
        id: "@sup-harbour"
      issued: 2026-03-02
      due: 2026-03-09
      state: waiting
      total: "1200.00"
      lines:
        - item: Studio rent, March
          quantity: 1
          price: "1200.00"
  - kind: entity
    id: inv-106
    name: Invoice 106
    category: "@cat-invoice"
    order: 5
    attributes:
      number: S-106
      supplier:
        project: "@project"
        id: "@sup-cloudbank"
      issued: 2026-03-03
      due: 2026-03-17
      state: waiting
      total: "2450.00"
      lines:
        - item: New server
          quantity: 1
          price: "2210.00"
        - item: Setup, hours
          quantity: 4
          price: "60.00"
  - kind: entity
    id: inv-107
    name: Invoice 107
    category: "@cat-invoice"
    order: 6
    attributes:
      number: S-107
      supplier:
        project: "@project"
        id: "@sup-papertrail"
      issued: 2026-03-05
      due: 2026-04-04
      state: draft
      total: "96.00"
      lines:
        - item: Stickers, sheet
          quantity: 32
          price: "3.00"
  - kind: entity
    id: led-01
    name: Opening balance
    category: "@cat-entry"
    order: 0
    attributes:
      date: 2026-01-01
      debit:
        project: "@project"
        id: "@acc-bank"
      credit:
        project: "@project"
        id: "@acc-equity"
      amount: "40000.00"
  - kind: entity
    id: led-02
    name: Rent, January
    category: "@cat-entry"
    order: 1
    attributes:
      date: 2026-01-02
      debit:
        project: "@project"
        id: "@acc-rent"
      credit:
        project: "@project"
        id: "@acc-payables"
      amount: "1200.00"
      invoice:
        project: "@project"
        id: "@inv-101"
  - kind: entity
    id: led-03
    name: Paid Harbour Offices
    category: "@cat-entry"
    order: 2
    attributes:
      date: 2026-01-05
      debit:
        project: "@project"
        id: "@acc-payables"
      credit:
        project: "@project"
        id: "@acc-bank"
      amount: "1200.00"
      invoice:
        project: "@project"
        id: "@inv-101"
  - kind: entity
    id: led-04
    name: Hosting, first quarter
    category: "@cat-entry"
    order: 3
    attributes:
      date: 2026-01-12
      debit:
        project: "@project"
        id: "@acc-hosting"
      credit:
        project: "@project"
        id: "@acc-payables"
      amount: "184.50"
      invoice:
        project: "@project"
        id: "@inv-102"
  - kind: entity
    id: led-05
    name: Paid Cloudbank Hosting
    category: "@cat-entry"
    order: 4
    attributes:
      date: 2026-01-20
      debit:
        project: "@project"
        id: "@acc-payables"
      credit:
        project: "@project"
        id: "@acc-bank"
      amount: "184.50"
      invoice:
        project: "@project"
        id: "@inv-102"
  - kind: entity
    id: led-06
    name: Website for a museum
    category: "@cat-entry"
    order: 5
    attributes:
      date: 2026-01-28
      debit:
        project: "@project"
        id: "@acc-bank"
      credit:
        project: "@project"
        id: "@acc-sales"
      amount: "18500.00"
  - kind: entity
    id: led-07
    name: Salaries, January
    category: "@cat-entry"
    order: 6
    attributes:
      date: 2026-01-30
      debit:
        project: "@project"
        id: "@acc-salaries"
      credit:
        project: "@project"
        id: "@acc-bank"
      amount: "14300.00"
  - kind: entity
    id: led-08
    name: Rent, February
    category: "@cat-entry"
    order: 7
    attributes:
      date: 2026-02-02
      debit:
        project: "@project"
        id: "@acc-rent"
      credit:
        project: "@project"
        id: "@acc-payables"
      amount: "1200.00"
      invoice:
        project: "@project"
        id: "@inv-103"
  - kind: entity
    id: led-09
    name: Paid Harbour Offices
    category: "@cat-entry"
    order: 8
    attributes:
      date: 2026-02-06
      debit:
        project: "@project"
        id: "@acc-payables"
      credit:
        project: "@project"
        id: "@acc-bank"
      amount: "1200.00"
      invoice:
        project: "@project"
        id: "@inv-103"
  - kind: entity
    id: led-10
    name: Posters and cards
    category: "@cat-entry"
    order: 9
    attributes:
      date: 2026-02-10
      debit:
        project: "@project"
        id: "@acc-printing"
      credit:
        project: "@project"
        id: "@acc-payables"
      amount: "342.80"
      invoice:
        project: "@project"
        id: "@inv-104"
  - kind: entity
    id: led-11
    name: Festival identity
    category: "@cat-entry"
    order: 10
    attributes:
      date: 2026-02-25
      debit:
        project: "@project"
        id: "@acc-bank"
      credit:
        project: "@project"
        id: "@acc-sales"
      amount: "17250.00"
  - kind: entity
    id: led-12
    name: Salaries, February
    category: "@cat-entry"
    order: 11
    attributes:
      date: 2026-02-27
      debit:
        project: "@project"
        id: "@acc-salaries"
      credit:
        project: "@project"
        id: "@acc-bank"
      amount: "14300.00"
  - kind: entity
    id: pay-01
    name: January
    category: "@cat-pay"
    description: The sum of all five salaries in the staffing table.
    order: 0
    attributes:
      from: 2026-01-01
      to: 2026-01-31
      state: paid
      total: "14300.00"
  - kind: entity
    id: pay-02
    name: February
    category: "@cat-pay"
    description: The sum of all five salaries in the staffing table.
    order: 1
    attributes:
      from: 2026-02-01
      to: 2026-02-28
      state: paid
      total: "14300.00"
  - kind: entity
    id: pay-03
    name: March
    category: "@cat-pay"
    description: The sum of all five salaries in the staffing table.
    order: 2
    attributes:
      from: 2026-03-01
      to: 2026-03-31
      state: planned
      total: "14300.00"
  - kind: entity
    id: task-quarter
    name: Close the first quarter
    category: "@cat-task"
    order: 0
    attributes:
      owner:
        project: "@project"
        id: "@per-omar"
      stage: next
      starts: 2026-03-23
      ends: 2026-04-03
  - kind: entity
    id: task-museum
    name: Museum website, second part
    category: "@cat-task"
    order: 1
    attributes:
      owner:
        project: "@project"
        id: "@per-tomas"
      stage: doing
      starts: 2026-03-02
      ends: 2026-03-27
  - kind: entity
    id: task-festival
    name: Festival posters
    category: "@cat-task"
    order: 2
    attributes:
      owner:
        project: "@project"
        id: "@per-june"
      stage: review
      starts: 2026-02-23
      ends: 2026-03-13
  - kind: entity
    id: task-lease
    name: Renew the office lease
    category: "@cat-task"
    order: 3
    attributes:
      owner:
        project: "@project"
        id: "@per-elif"
      stage: doing
      starts: 2026-03-09
      ends: 2026-03-20
  - kind: entity
    id: task-prices
    name: New price list
    category: "@cat-task"
    order: 4
    attributes:
      owner:
        project: "@project"
        id: "@per-vera"
      stage: done
      starts: 2026-02-09
      ends: 2026-02-20
  - kind: entity
    id: flow-invoice
    name: Pay a supplier
    category: "@cat-process"
    description: Small invoices go straight to payment. Anything above 1,000 EUR needs the director.
    order: 1
    attributes:
      summary: From an invoice in the mailbox to a line in the ledger
    scenario:
      inputs:
        - key: total
          name: Invoice total
          type: decimal
          unit: EUR
          required: true
        - key: matches
          name: Matches the order
          type: boolean
          required: true
      variables: []
      outputs: []
  - kind: entity
    id: flow-invoice-start
    name: An invoice arrives
    category: "@cat-step"
    parent: "@flow-invoice"
    order: 0
    step:
      type: start
    attributes:
      owner:
        project: "@project"
        id: "@pos-manager"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-enter"
        weight: 1
  - kind: entity
    id: flow-invoice-enter
    name: Enter the invoice
    category: "@cat-step"
    parent: "@flow-invoice"
    order: 1
    step:
      type: input
      inputs:
        - total
        - matches
    attributes:
      owner:
        project: "@project"
        id: "@pos-manager"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-check"
        weight: 1
    body: Create a record in **Supplier invoices** and attach the scan.
  - kind: entity
    id: flow-invoice-check
    name: Does it match the order?
    category: "@cat-step"
    parent: "@flow-invoice"
    order: 2
    step:
      type: condition
      when:
        op: eq
        left:
          input: matches
        right:
          value: true
    attributes:
      owner:
        project: "@project"
        id: "@pos-accountant"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-limit"
        weight: 1
        outcome: "true"
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-return"
        weight: 1
        outcome: "false"
  - kind: entity
    id: flow-invoice-limit
    name: More than 1,000 EUR?
    category: "@cat-step"
    parent: "@flow-invoice"
    order: 3
    step:
      type: condition
      when:
        op: gt
        left:
          input: total
        right:
          value: "1000.00"
          type: decimal
          unit: EUR
    attributes:
      owner:
        project: "@project"
        id: "@pos-accountant"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-decide"
        weight: 1
        outcome: "true"
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-pay"
        weight: 1
        outcome: "false"
  - kind: entity
    id: flow-invoice-decide
    name: Director decides
    category: "@cat-step"
    parent: "@flow-invoice"
    order: 4
    step:
      type: choice
    attributes:
      owner:
        project: "@project"
        id: "@pos-director"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-pay"
        weight: 1
        outcome: approve
        label: Approve
      - id: then-2
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-return"
        weight: 1
        outcome: reject
        label: Reject
  - kind: entity
    id: flow-invoice-pay
    name: Pay and record
    category: "@cat-step"
    parent: "@flow-invoice"
    order: 5
    step:
      type: action
      action:
        name: Prepare the payment
    attributes:
      owner:
        project: "@project"
        id: "@pos-accountant"
    relations:
      - id: then-1
        type: "@rel-then"
        target:
          project: "@project"
          id: "@flow-invoice-done"
        weight: 1
    body: Debit **Supplier debts**, credit **Bank**. This sample never contacts a bank.
  - kind: entity
    id: flow-invoice-return
    name: Send it back
    category: "@cat-step"
    parent: "@flow-invoice"
    order: 6
    step:
      type: end
      result: returned
    attributes:
      owner:
        project: "@project"
        id: "@pos-manager"
  - kind: entity
    id: flow-invoice-done
    name: Paid
    category: "@cat-step"
    parent: "@flow-invoice"
    order: 7
    step:
      type: end
      result: paid
    attributes:
      owner:
        project: "@project"
        id: "@pos-accountant"
  - kind: sheet
    id: sheet-team
    name: Team
    order: 2
    view:
      layout: manual
      mode: graph
    placements:
      - id: place-1
        ref:
          project: "@project"
          id: "@per-vera"
        x: 0
        y: 0
      - id: place-2
        ref:
          project: "@project"
          id: "@per-omar"
        x: -330
        y: 210
      - id: place-3
        ref:
          project: "@project"
          id: "@per-june"
        x: 0
        y: 210
      - id: place-4
        ref:
          project: "@project"
          id: "@per-tomas"
        x: 330
        y: 210
      - id: place-5
        ref:
          project: "@project"
          id: "@per-elif"
        x: -330
        y: 420
    links: []
---
A staffing table, people, invoices, payroll, a ledger, a payment process and a dashboard with decisions.