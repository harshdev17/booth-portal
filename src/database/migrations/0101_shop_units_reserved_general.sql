-- Migration 0101: Add a generic 'reserved_general' status to shop_units —
-- a manual admin hold, not tied to any application/payment and not
-- specifically for KDB's own use (that's 'reserved_for_kdb') or an upcoming
-- direct allotment (that's 'reserved_for_direct_allotment'). Per explicit
-- request 2026-12-01: a plain "Reserved" option settable from Add/Edit/
-- Bulk update and the CSV import.
ALTER TABLE shop_units
  MODIFY COLUMN status ENUM('available', 'reserved', 'reserved_for_direct_allotment', 'reserved_for_kdb', 'reserved_general', 'allotted', 'cancelled', 'rejected') NOT NULL DEFAULT 'available';
