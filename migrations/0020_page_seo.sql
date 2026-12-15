-- Search and share details for each page: a title, a description and a share image (from the consented library).
-- Drafts and published copies are kept separately, like the page text.
ALTER TABLE pages ADD COLUMN seo_title TEXT;
ALTER TABLE pages ADD COLUMN seo_description TEXT;
ALTER TABLE pages ADD COLUMN seo_image_media_id TEXT REFERENCES media(id);
ALTER TABLE pages ADD COLUMN published_seo_title TEXT;
ALTER TABLE pages ADD COLUMN published_seo_description TEXT;
ALTER TABLE pages ADD COLUMN published_seo_image_media_id TEXT REFERENCES media(id);
