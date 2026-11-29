-- Public (but unguessable) token for fetching an application's Allotment
-- Letter PDF directly, with no auth header — needed so AiSensy's WhatsApp
-- document-header template can fetch the file itself from its own server
-- (its Campaign API only accepts a media URL, no Bearer token/cookie), per
-- explicit request (2026-11-29): "ye msg mein direct letter hi share kar
-- sakte hain kya?". Plaintext (not hashed, unlike access_token_hash) since
-- it must appear directly in a URL for a third party (AiSensy) to fetch —
-- there is nothing to verify against a hash here, the token itself IS the
-- bearer credential, same principle as a long randomly-generated share
-- link. Set once, the first time a letter is released, and never rotated —
-- confirmed with the admin that this link should "hamesha valid rahe"
-- (always remain valid), not expire.
ALTER TABLE applications
  ADD COLUMN allotment_letter_public_token VARCHAR(64) NULL AFTER allotment_letter_released_at,
  ADD UNIQUE KEY uq_applications_allotment_letter_public_token (allotment_letter_public_token);
