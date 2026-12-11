-- Older admin imports populated only the Floccus index. Copy those bookmarks
-- once when the independent library has never held any nodes for that user.
-- Reusing ids is safe because these are separate tables, and it preserves
-- parent references without changing the original sync index.
WITH RECURSIVE
eligible_users(user_id) AS MATERIALIZED (
  SELECT DISTINCT source.user_id
  FROM bookmark_nodes AS source
  WHERE NOT EXISTS (
    SELECT 1 FROM library_nodes AS existing WHERE existing.user_id = source.user_id
  )
),
ordered(id, user_id, parent_id, node_type, title, url, position, depth) AS (
  SELECT source.id, source.user_id, source.parent_id, source.node_type,
         source.title, source.url, source.position, 0
  FROM bookmark_nodes AS source
  JOIN eligible_users AS eligible ON eligible.user_id = source.user_id
  WHERE source.parent_id IS NULL
  UNION ALL
  SELECT child.id, child.user_id, child.parent_id, child.node_type,
         child.title, child.url, child.position, parent.depth + 1
  FROM bookmark_nodes AS child
  JOIN ordered AS parent ON parent.id = child.parent_id AND parent.user_id = child.user_id
)
INSERT INTO library_nodes (id, user_id, parent_id, node_type, title, url, position)
SELECT id, user_id, parent_id, node_type,
       CASE WHEN TRIM(title) = '' THEN '未命名' ELSE SUBSTR(TRIM(title), 1, 512) END,
       url, MAX(position, 0)
FROM ordered
WHERE node_type = 'folder'
   OR (node_type = 'bookmark' AND LENGTH(url) <= 4096
       AND (LOWER(url) LIKE 'http://%' OR LOWER(url) LIKE 'https://%'))
ORDER BY depth, position, id;
