-- Never manufacture an original address for legacy rows.
ALTER TABLE refs ADD COLUMN original_url TEXT;
CREATE TABLE agent_records (
 item INTEGER NOT NULL REFERENCES items(id),
 digest TEXT NOT NULL, captured TEXT NOT NULL, payload TEXT NOT NULL,
 PRIMARY KEY(item,digest)
);
CREATE INDEX ref_item ON refs(item,discovered);
CREATE INDEX backlog ON items(saved,read_at,created);
CREATE INDEX score_lookup ON items(score DESC,id);
-- Manual events are locked. Reconsider previous automatic groups under the new rule.
UPDATE items SET event=NULL WHERE locked=0 AND event IN
 (SELECT id FROM events WHERE notes='{}' AND NOT EXISTS
 (SELECT 1 FROM items i WHERE i.event=events.id AND i.locked=1));
UPDATE sources SET etag=NULL,modified=NULL WHERE kind='rss';
