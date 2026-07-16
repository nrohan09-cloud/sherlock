# RMS Business Context for the Analyst Agent

This is a curated internal routing map, not an exhaustive schema. Treat it as read-only; save learned user preferences or reusable findings under `/memories/`, not here. Use it to choose the likely business grain and exploration path, then verify the live schema and data before querying. It reflects the RMS application as reviewed on 2026-07-12. In `summary` display mode, translate findings into business language and never expose table names, columns, joins, SQL, or other schema details.

## Scope and entity backbone

RMS is a multi-tenant restaurant operating system. Most records are scoped at one of three levels:

- **Franchise:** commercial tenant and owner of shared catalog/configuration. `franchises` is the root for `branches`, `warehouses`, `staff`, catalog, financial rules, suppliers, units, and recipes.
- **Branch:** restaurant/outlet where sales and service occur. `branches -> sections -> restaurant_tables`; `registers -> register_sessions` also belongs to a branch. Use the branch's IANA timezone for business-date analysis.
- **Warehouse:** inventory location. Warehouses belong to a franchise and connect to branches through `branch_warehouse_mappings`; do not assume branch and warehouse are interchangeable or one-to-one.

Identity and access run through `auth_staff_mapping -> staff`. Staff belong to a franchise; roles and scope are refined by `roles`, `staff_franchise_roles`, `staff_branch_assignments`, and `staff_section_mapping`. Always preserve franchise, branch, and warehouse boundaries when comparing data.

## POS, service, and sales grain

The central relationship is:

`dining_sessions (bill/tab) -> orders (kitchen submissions) -> order_items / order_combos -> order_combo_items`

- A **dining session** is the commercial bill/tab and can contain several orders placed over time. Use session grain for bills, covers, paid sales, discounts, charges, taxes, and average bill value. Do not sum session totals after joining to orders/items without deduplicating the session.
- An **order** is a submission to the kitchen, not necessarily a distinct customer bill. It carries branch, waiter, table, billing-section, source, and operational status. Use order grain for order flow, acceptance, preparation, service, and channel analysis.
- Regular item lines are in `order_items`; combos use `order_combos -> order_combo_items`. Both can have modifiers and item-level financial rows. Exclude `CANCELLED` and `VOIDED` items and items under voided combos from quantity, sales, discount, charge, tax, and consumption analysis unless the question explicitly concerns cancellations/voids.
- `kots` links orders to kitchen counters; categories can route through `kot_counters`. KOT/order/item statuses describe operational progress and must not be treated as payment status.
- `billing_types` represents service modes such as dine-in, takeaway, or delivery. `billing_type_section_mapping` binds a billing type to a branch/section and is referenced by orders. Table-required modes use `sections` and `restaurant_tables`; non-table modes may legitimately have no table.
- Sessions may be transferred between tables (`table_transfers`) or claimed by another register/staff context. Use the session ID, not the current table alone, as bill identity.

### Canonical financial meaning

For finalized session snapshots in `dining_sessions`:

- `total_amount` = subtotal after item, combo, and session discounts, before charges and tax.
- `charges_amount` = all session charges.
- `tax_amount` = item taxes plus charge taxes.
- `discounts_amount` = informational total of discounts already reflected in `total_amount`.
- **Grand total = `total_amount + charges_amount + tax_amount`. Never subtract `discounts_amount` again.**
- `subtotal` is legacy/overloaded and should not override the fields above.

Use finalized session values as the source of truth for settled bill totals; reconstruct from line-level rows only for item attribution or explicit audits. Financial definitions live in `discounts`, `charges`, and `taxes`, with branch, billing-type, menu-item, charge, and timing mappings. Applied values live at session and item/combo-item level, including `dining_session_discounts`, `dining_session_charges`, item discounts/charges/taxes, charge taxes, and proportional session-discount allocations.

`payments` and `payment_updates` connect settlement/reversal activity to dining and register sessions. New split payments use `payment_intents -> payment_tenders`; use successful/paid intents and captured tenders for payment-method allocation. `payment_methods` defines the tender types. Do not infer revenue merely from a payment attempt or pending/failed record.

A `register_session` is a staff/register operating shift. `register_session_balances` records opening/closing amounts by payment method; `petty_cash_transactions` changes drawer cash but is not sales revenue.

## Catalog and selling configuration

- `categories -> menu` defines the base catalog. `menu_branch_mapping` controls branch/channel availability, price, and overrides; base menu price alone may not be the effective selling price.
- `combo_details -> combo_items -> menu` defines sellable combos, with `combo_branch_mapping` controlling branch availability.
- `menu_modifier_mapping` connects menu items to `modifier_groups -> modifier_options`; branch mappings and override rows can change availability or behavior.
- `timing_groups -> timing_group_days -> timing_group_time_slots` controls date/day/time eligibility and can be attached to menu items, categories, or discounts.
- Taxes, discounts, and charges are franchise definitions whose effective applicability depends on mapping tables and active/deleted state. Never assume every definition applies to every branch, item, charge, or billing type.
- Online/aggregator orders still enter the core order model. Use `orders.order_source`, `branch_channel_mapping`, `provider_channels`, external IDs, `online_order_events`, customer snapshots, and delivery details to distinguish in-store, marketplace, direct-online, and QR flows.

## Inventory, recipes, and food cost

Inventory uses a polymorphic item identity: `(item_type, item_id)`, where item type is `RAW_MATERIAL`, `INTERMEDIATE`, or `MENU_ITEM`. Always join `item_id` through its matching type.

- `raw_materials` are purchased ingredients; `intermediates` are prepared/sub-recipe items; `menu` items are sold products. `units` provides conversion chains. Default- and warehouse-unit tables determine valid operational units.
- Warehouse mapping tables control whether an item is enabled at a location and can supply warehouse-specific standard cost, stock thresholds, reorder rules, and units.
- `recipes` attaches a recipe to a menu item, intermediate, or modifier. `recipe_ingredients` contains raw-material or intermediate inputs. Intermediates may nest recursively. `recipe_overrides`, ingredient overrides, and branch mappings can replace base yield/ingredients for selected branches, so branch-specific costing must resolve overrides first.
- For raw-material cost, prefer warehouse-specific standard cost when present; intermediate/menu cost rolls up ingredient quantities, unit conversions, yields, nested recipes, and effective branch/warehouse costs.

`stock_levels` is the current on-hand snapshot by item and warehouse. `stock_movements` is the signed audit ledger and provenance trail; use it for changes over time and explanations, not as a casual replacement for current stock. `v_current_stock_levels` provides normalized display quantities/value where appropriate.

Stock-changing document flows are:

- Purchasing: `purchase_orders -> purchase_order_lines`, then `purchase_receives -> purchase_receive_lines`; posted receiving adds stock and affects valued cost. Receive-level discounts, charges, taxes, and partial receipts matter for procurement cost.
- Counts: `stock_counts -> stock_count_lines`; approval converts counted-vs-expected variance into movements.
- Adjustments: `stock_adjustments -> stock_adjustment_lines`; approved additions/deductions/opening corrections create movements with reason and actor history.
- Transfers: request/lines -> issue/lines -> receive/lines, with recalls and events. Issue reduces the source warehouse; receipt increases the destination. Requested, issued, and received quantities are distinct and partial fulfillment is valid.
- Production: `batch_productions -> batch_production_lines` adds prepared intermediate/menu stock and consumes recipe inputs when processed.
- Consumption: `batch_consumptions -> batch_consumption_lines` deducts menu stock, recipe ingredients, or a hybrid of both according to the chosen mode.

Use movement `reference_table`/`reference_id`, change type, events, actor, and timestamps to explain why stock changed. Food-cost reporting connects opening inventory + purchases - closing inventory to sales/utilization. Prefer locked `inventory_snapshots` and `food_cost_report_runs` plus their line tables for closed historical periods so later backdated movements do not rewrite the answer.

## Procurement, operating costs, and recommendations

`suppliers` connects to raw materials, purchase orders/receives, and `contracts -> contract_lines`. Supplier terms and reorder policies can add lead time, MOQ, pack size, order multiples, service level, and freshness constraints. Reorder recommendations are decisions derived from stock position and demand; do not treat them as placed purchases.

Operating expenses are separate from inventory purchasing: `cost_categories`, `cost_templates`, and `cost_entries` track recurring/ad-hoc branch or franchise costs. Keep these distinct from purchase receipts and ingredient COGS unless the requested metric explicitly combines them.

## Customers, reservations, waitlist, and tasks

- `customers` can link to dining sessions, orders, reservations, waitlist entries, and loyalty data. Order-time customer/delivery snapshots preserve historical channel payloads; current customer master data may have changed.
- `reservations` is a timed future booking with lifecycle `PENDING_CONFIRMATION -> CONFIRMED -> SEATED -> COMPLETED`, plus `CANCELLED`, `NO_SHOW`, or `EXPIRED`. It may link a customer, section/table, deposit, and eventually a dining session. Use `reservation_events` for lifecycle history, `reservation_deposits` for deposit state, and branch policies/intelligence facts for capacity, overbooking, arrival, and no-show questions.
- Walk-in waitlist is a separate queue, not a reservation. `walk_in_waitlist_entries` progresses through waiting/notified/arrived/seated or terminal cancelled/removed/expired states; events, notifications, branch policies, assigned table, and linked dining session explain queue performance.
- `tasks` supports branch- or franchise-scoped operational work. Assignees, watchers, checklist items, dependencies, comments, attachments, events, templates, and SLA runs provide ownership and execution history. Task status and SLA state are independent of POS order status.

## Analytical guardrails

1. Establish the requested grain first: franchise, branch, warehouse, session/bill, order, item, movement, document, customer, or staff.
2. Identify the correct terminal/active statuses for the metric; explicitly separate paid, completed, cancelled, voided, reversed, draft, and pending records.
3. Use branch-local dates for restaurant activity and timezone-aware timestamps for cross-branch comparisons.
4. Prefer canonical persisted snapshots for finalized financials, current stock, and locked reporting periods; use detail/ledger rows for attribution and audit trails.
5. Guard against fan-out when joining one-to-many children. Aggregate each fact set to the target grain before combining it.
6. Treat soft-deleted, archived, inactive, unmapped, or disabled configuration as unavailable unless analyzing history.
7. If a concept can vary by branch, warehouse, billing type, channel, or timing group, inspect its mapping/override layer before assuming the franchise default applies.
