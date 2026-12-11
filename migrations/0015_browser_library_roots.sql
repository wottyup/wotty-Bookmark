-- Keep browser-style system folders as the only visible top-level nodes.
ALTER TABLE library_nodes ADD COLUMN system_root TEXT
  CHECK (system_root IS NULL OR (node_type = 'folder' AND parent_id IS NULL
    AND system_root IN ('bookmark_bar', 'other', 'mobile')));

WITH candidates AS (
  SELECT id, user_id, position,
    CASE
      WHEN LOWER(TRIM(title)) IN ('收藏夹栏', '书签栏', '書籤列', 'bookmarks bar', 'favorites bar', 'favourites bar') THEN 'bookmark_bar'
      WHEN LOWER(TRIM(title)) IN ('其他收藏夹', '其他书签', '其它书签', 'other bookmarks', 'other favorites', 'other favourites') THEN 'other'
      WHEN LOWER(TRIM(title)) IN ('移动设备收藏夹', '移动设备书签', '移动书签', 'mobile bookmarks', 'mobile favorites', 'mobile favourites') THEN 'mobile'
    END AS kind
  FROM library_nodes
  WHERE parent_id IS NULL AND node_type = 'folder' AND deleted_at IS NULL
), chosen AS (
  SELECT id, kind, ROW_NUMBER() OVER (PARTITION BY user_id, kind ORDER BY position, id) AS rank
  FROM candidates WHERE kind IS NOT NULL
)
UPDATE library_nodes SET system_root = chosen.kind
FROM chosen WHERE library_nodes.id = chosen.id AND chosen.rank = 1;

INSERT INTO library_nodes (id, user_id, node_type, title, position, system_root)
SELECT randomblob(16), users.id, 'folder', '收藏夹栏', 0, 'bookmark_bar'
FROM users
WHERE EXISTS (SELECT 1 FROM library_nodes WHERE user_id = users.id)
  AND NOT EXISTS (SELECT 1 FROM library_nodes WHERE user_id = users.id AND system_root = 'bookmark_bar');

-- Append displaced nodes after existing bar children, preserving their order,
-- identities and complete subtrees. Trashed nodes retain their restore metadata.
WITH displaced AS (
  SELECT node.id, bar.id AS bar_id,
    COALESCE((SELECT MAX(child.position) FROM library_nodes child
              WHERE child.parent_id = bar.id AND child.deleted_at IS NULL), -1)
      + ROW_NUMBER() OVER (PARTITION BY node.user_id ORDER BY node.position, node.id) AS destination
  FROM library_nodes node
  JOIN library_nodes bar ON bar.user_id = node.user_id AND bar.system_root = 'bookmark_bar'
  WHERE node.parent_id IS NULL AND node.system_root IS NULL AND node.deleted_at IS NULL
)
UPDATE library_nodes SET parent_id = displaced.bar_id, position = displaced.destination,
  updated_at = CURRENT_TIMESTAMP
FROM displaced WHERE library_nodes.id = displaced.id;

UPDATE library_nodes SET position = CASE system_root WHEN 'bookmark_bar' THEN 0 WHEN 'other' THEN 1 ELSE 2 END
WHERE system_root IS NOT NULL;

CREATE UNIQUE INDEX library_nodes_system_root_idx
  ON library_nodes(user_id, system_root) WHERE system_root IS NOT NULL;
