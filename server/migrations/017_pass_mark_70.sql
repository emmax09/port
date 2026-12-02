-- The score a topic idea needs before it may be written drops from 75 to 70. A site still on the
-- old figure (saved as 75) moves with it; any other figure the owner chose is left alone.
UPDATE site_settings SET value_json = json_set(value_json, '$.threshold', 70)
WHERE key = 'editorial' AND json_valid(value_json) AND json_extract(value_json, '$.threshold') = 75;
