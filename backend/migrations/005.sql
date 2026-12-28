-- Additive. Keep the transport, library and all user edits separate.
ALTER TABLE items ADD COLUMN observed TEXT;
CREATE TABLE drive_files (
 digest TEXT PRIMARY KEY, packet TEXT UNIQUE, folder TEXT NOT NULL,
 received TEXT NOT NULL, collected TEXT, added INTEGER NOT NULL,
 duplicates INTEGER NOT NULL, error TEXT, requests INTEGER, runtime INTEGER,
 pending INTEGER, skipped INTEGER DEFAULT 0
);
CREATE INDEX drive_times ON drive_files(folder,collected);
CREATE TABLE drive_paths (
 root TEXT, location TEXT, stamp TEXT, digest TEXT,
 PRIMARY KEY(root,location)
);
CREATE INDEX drive_receipt_lookup ON drive_paths(root,digest);
CREATE TABLE drive_status (
 root TEXT, kind TEXT, config TEXT, name TEXT, collected TEXT,
 status TEXT, error TEXT, requests INTEGER, added INTEGER, duplicates INTEGER, skipped INTEGER,
 PRIMARY KEY(root,kind,config)
);
