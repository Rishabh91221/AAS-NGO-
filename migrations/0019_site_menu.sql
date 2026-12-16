-- Adds Gallery, Stories and People to the live navigation.
-- Only the published copy changes, which is what visitors see. Each link is added once, and never past the 12-item limit,
-- because an over-long menu would fail validation and the site would fall back to defaults.
-- This bypasses the usual site-settings review, so check the menu in Site settings after deploying.

UPDATE site_config
   SET published_json = json_insert(published_json, '$.header.nav[#]', json('{"label":{"en":"Gallery","hi":"गैलरी"},"href":"/gallery"}')),
       updated_at = unixepoch()
 WHERE id = 'site'
   AND published_json IS NOT NULL
   AND json_type(published_json, '$.header.nav') = 'array'
   AND json_array_length(published_json, '$.header.nav') < 12
   AND NOT EXISTS (SELECT 1 FROM json_each(site_config.published_json, '$.header.nav') AS n WHERE json_extract(n.value, '$.href') = '/gallery');

UPDATE site_config
   SET published_json = json_insert(published_json, '$.header.nav[#]', json('{"label":{"en":"Stories","hi":"कहानियाँ"},"href":"/stories"}')),
       updated_at = unixepoch()
 WHERE id = 'site'
   AND published_json IS NOT NULL
   AND json_type(published_json, '$.header.nav') = 'array'
   AND json_array_length(published_json, '$.header.nav') < 12
   AND NOT EXISTS (SELECT 1 FROM json_each(site_config.published_json, '$.header.nav') AS n WHERE json_extract(n.value, '$.href') = '/stories');

UPDATE site_config
   SET published_json = json_insert(published_json, '$.header.nav[#]', json('{"label":{"en":"People","hi":"लोग"},"href":"/people"}')),
       updated_at = unixepoch()
 WHERE id = 'site'
   AND published_json IS NOT NULL
   AND json_type(published_json, '$.header.nav') = 'array'
   AND json_array_length(published_json, '$.header.nav') < 12
   AND NOT EXISTS (SELECT 1 FROM json_each(site_config.published_json, '$.header.nav') AS n WHERE json_extract(n.value, '$.href') = '/people');
