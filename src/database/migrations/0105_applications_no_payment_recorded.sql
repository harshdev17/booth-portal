-- Migration 0105: per-application "no payment recorded" flag.
--
-- Distinct from `payments.count_in_reports` (migration 0104): that flag still
-- implies a real `payments` row exists, just excluded from totals. This flag
-- means the admin deliberately recorded NO payment row at all for this
-- allotment — no amount, no method, no notification sent — and listings
-- should show "Payment in Bank" instead of "Free Allotment" for it
-- ("mark as sttus .. no payment recoded for this", 2026-12-12).
ALTER TABLE applications ADD COLUMN allotted_no_payment_recorded TINYINT(1) NOT NULL DEFAULT 0 AFTER status;
