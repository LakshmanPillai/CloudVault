ALTER TABLE links
 ADD COLUMN password_hash varchar(100),
 ADD COLUMN download_limit integer CHECK(download_limit BETWEEN 1 AND 10000),
 ADD COLUMN downloads bigint NOT NULL DEFAULT 0,
 ADD CONSTRAINT valid_download_count CHECK(downloads>=0 AND (download_limit IS NULL OR downloads<=download_limit));
