ALTER TABLE blog_posts ADD COLUMN content_blocks_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE projects ADD COLUMN content_blocks_json TEXT NOT NULL DEFAULT '[]';
