---
lore: 2
kind: sheet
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
        category: cat-invoice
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
        category: cat-invoice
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
        category: cat-position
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
        category: cat-invoice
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
        category: cat-invoice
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
        category: cat-entry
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
---
