-- A few words shown over an article's cover (for example "Site speed"). Drawn by the page as real
-- text, so it stays sharp at every size.
ALTER TABLE blog_posts ADD COLUMN cover_label TEXT NOT NULL DEFAULT '';
