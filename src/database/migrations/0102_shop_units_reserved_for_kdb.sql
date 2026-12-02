-- Migration 0102: Add 'reserved_for_kdb' status to shop_units — a stall held
-- back for KDB's own internal use, never public, never tied to an applicant
-- or payment. Treated like reserved_for_direct_allotment everywhere else in
-- the app (excluded from public availability, direct allotment, and stall
-- interchange), per explicit request 2026-12-01.
ALTER TABLE shop_units
  MODIFY COLUMN status ENUM('available', 'reserved', 'reserved_for_direct_allotment', 'reserved_for_kdb', 'allotted', 'cancelled', 'rejected') NOT NULL DEFAULT 'available';
