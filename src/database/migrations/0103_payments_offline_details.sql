-- Offline/cash "Mark as Paid" payments only ever recorded their method,
-- reference/receipt number, and remarks as a concatenated note on
-- direct_allotments.notes and as JSON inside an audit_logs entry — neither
-- of which the Payments list or the application's Allotment Payment tab
-- reads from. Add dedicated columns on payments itself so this data is
-- queryable where it's actually displayed (confirmed live, 2026-12-10).
ALTER TABLE payments
  ADD COLUMN offline_payment_method VARCHAR(50) NULL AFTER razorpay_order_id,
  ADD COLUMN offline_reference_number VARCHAR(100) NULL AFTER offline_payment_method,
  ADD COLUMN offline_remarks TEXT NULL AFTER offline_reference_number;
