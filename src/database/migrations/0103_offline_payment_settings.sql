-- Migration 0103: admin-controlled toggle for whether offline/cash
-- ("Mark as Paid") payments count in the Payments list, dashboard revenue
-- totals, and reports/exports.
--
-- Single-row table (id is always 1), same convention as site_mode_settings.
-- count_in_reports defaults to 0 (OFF) deliberately, NOT the usual "no
-- opinion yet" default of 1 — the client's current instruction is that
-- these offline payments should NOT count anywhere except as a note on the
-- application's own detail page, so this table's seed value reflects that
-- starting state. A toggle (not a hardcoded removal) because the client may
-- reverse this decision later ("kal bole ga ki ye payments show honi
-- chahiye") — flipping this one value restores the old "counts everywhere"
-- behavior with no code change.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS offline_payment_settings (
  id                  BIGINT UNSIGNED PRIMARY KEY,
  count_in_reports    TINYINT(1) NOT NULL DEFAULT 0,
  updated_by_user_id  BIGINT UNSIGNED NULL,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_offline_payment_settings_user FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO offline_payment_settings (id, count_in_reports) VALUES (1, 0)
ON DUPLICATE KEY UPDATE id = id;
