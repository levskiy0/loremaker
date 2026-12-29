---
lore: 2
kind: plan
id: plan-reserve
name: Stock reservations
tasks:
  - id: column
    title: Add the reserved column
    owner: Nia
    status: done
    due: 2026-02-17
    targets:
      - project: project-market
        id: tbl-stock
  - id: backfill
    title: Backfill from unpaid orders
    owner: Nia
    status: doing
    due: 2026-02-20
    requires:
      - column
    targets:
      - project: project-market
        id: mig-reserve
  - id: check
    title: Switch on the check
    owner: Oren
    status: todo
    due: 2026-02-24
    requires:
      - backfill
    targets:
      - project: project-market
        id: rule-stock
  - id: checkout
    title: Reserve during checkout
    owner: Oren
    status: todo
    due: 2026-02-27
    requires:
      - check
    targets:
      - project: project-market
        id: tbl-orders
---
