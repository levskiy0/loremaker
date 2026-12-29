---
lore: 2
kind: entity
id: tbl-orders
name: orders
category: cat-table
parent: db-market
attributes:
  purpose: One checkout
order: 6
mark: star
---
An order never changes its lines after payment. A correction is a new order or a refund.

```sql
select status, count(*), sum(total_cents) from orders group by status;
```