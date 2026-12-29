---
lore: 2
kind: entity
id: db-market
name: market
category: cat-database
attributes:
  engine: PostgreSQL 17
  host: db.internal
---
One database, one schema. Money is stored in cents as `integer`, times in UTC as `timestamptz`.