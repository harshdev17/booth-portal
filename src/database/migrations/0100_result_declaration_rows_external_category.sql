-- Adds a 3rd result-declaration purpose for "external apply" categories
-- (applicants fill a Google Form outside our system, e.g. Saras Jyotisar,
-- Mela Ground) — uploading this sheet CREATES the application (there is no
-- pre-existing one to look up by application number, unlike draw_allotment/
-- auction_result). See .ai/CHANGELOG.md 2026-11-30.
ALTER TABLE result_declaration_rows
  MODIFY purpose ENUM('draw_allotment', 'auction_result', 'external_category_allotment')
  NOT NULL DEFAULT 'draw_allotment';
