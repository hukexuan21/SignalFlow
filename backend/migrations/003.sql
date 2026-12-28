CREATE TABLE repo_evidence(item INTEGER PRIMARY KEY, ts TEXT, details TEXT);
CREATE INDEX activity_item ON activity(item,ts);
CREATE INDEX star_day ON stars(day,item);
