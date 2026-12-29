---
lore: 2
kind: entity
id: tbl-bookings
name: bookings
category: cat-table
parent: db-bookings
attributes:
  purpose: One reserved seat
---
The unique index on `(sailing_id, seat_id)` where `status = 'confirmed'` decides who gets the seat. The API turns its violation into `409 SEAT_TAKEN`.