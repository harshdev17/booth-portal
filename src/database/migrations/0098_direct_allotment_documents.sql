-- Optional supporting documents for a Direct Allotment made under a
-- custom/draft category (2026-11-28) — one with no real public apply form,
-- so it has no category_document_definitions and can't use the normal
-- application_documents flow. Up to 3 per allotment, admin-uploaded at
-- creation time from the "Add Booth/Stall" dialog, stored in R2 under a
-- "direct-allotment-documents/" prefix — same pattern as category_maps
-- (migration 0047) / notification_files (migration 0074), served via a
-- permission-gated route (never public — these can contain Aadhaar/ID proof
-- scans, unlike maps/notification files).
CREATE TABLE direct_allotment_documents (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  direct_allotment_id BIGINT UNSIGNED NOT NULL,
  file_path           VARCHAR(255) NOT NULL,
  original_filename   VARCHAR(255) NULL,
  mime_type           VARCHAR(100) NOT NULL,
  uploaded_by_user_id BIGINT UNSIGNED NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_direct_allotment_documents_allotment FOREIGN KEY (direct_allotment_id) REFERENCES direct_allotments(id) ON DELETE CASCADE,
  CONSTRAINT fk_direct_allotment_documents_uploaded_by FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
