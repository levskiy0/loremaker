---
lore: 2
kind: entity
id: tbl-orders
name: orders
category: cat-table
description: An order never changes its lines after payment. A correction is a new order or a refund.
parent: db-market
attributes:
  purpose: One checkout
order: 6
mark: star
---
```sql
select status, count(*), sum(total_cents) from orders group by status;
```