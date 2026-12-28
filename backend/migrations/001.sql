CREATE TABLE sources(
 id INTEGER PRIMARY KEY,name TEXT UNIQUE,kind TEXT,config TEXT,enabled INT,
 status TEXT DEFAULT 'pending',last_ok TEXT,error TEXT,added INT DEFAULT 0,
 seen INT DEFAULT 0,etag TEXT,modified TEXT,attempt TEXT);
CREATE TABLE items(
 id INTEGER PRIMARY KEY,url TEXT UNIQUE,title TEXT,summary TEXT,author TEXT,source TEXT,
 kind TEXT,published TEXT,created TEXT,updated TEXT,fingerprint TEXT,
 category TEXT,tags TEXT,info TEXT,score INT,confidence INT,reasons TEXT,grade TEXT,
 state TEXT DEFAULT 'inbox',saved INT DEFAULT 0,read_at TEXT,folder TEXT DEFAULT '',
 notes TEXT DEFAULT '',project TEXT DEFAULT '',practice TEXT DEFAULT '',review TEXT DEFAULT '',
 feedback TEXT DEFAULT '{}',event INT,locked INT DEFAULT 0);
CREATE INDEX fingerprint ON items(fingerprint);
CREATE INDEX item_score ON items(score DESC,created DESC);
CREATE INDEX item_event ON items(event);
CREATE VIRTUAL TABLE search USING fts5(title,summary,tags,notes,author,project,tokenize='unicode61');
CREATE TRIGGER search_add AFTER INSERT ON items BEGIN
 INSERT INTO search(rowid,title,summary,tags,notes,author,project) VALUES(new.id,new.title,new.summary,new.tags,new.notes,new.author,new.project);
END;
CREATE TRIGGER search_change AFTER UPDATE OF title,summary,tags,notes,author,project ON items BEGIN
 UPDATE search SET title=new.title,summary=new.summary,tags=new.tags,notes=new.notes,author=new.author,project=new.project WHERE rowid=new.id;
END;
CREATE TABLE refs(item INT,source TEXT,url TEXT,title TEXT,discovered TEXT,PRIMARY KEY(item,source,url));
CREATE TABLE scores(item INT,ts TEXT,version TEXT,score INT,confidence INT,details TEXT,weights TEXT);
CREATE INDEX score_item ON scores(item);
CREATE TABLE runs(id INTEGER PRIMARY KEY,ts TEXT,source TEXT,status TEXT,seen INT,added INT,duplicates INT,ms INT,error TEXT);
CREATE TABLE stars(item INT,day TEXT,value INT,PRIMARY KEY(item,day));
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);
CREATE TABLE activity(item INT,ts TEXT,action TEXT);
CREATE TABLE events(id INTEGER PRIMARY KEY,title TEXT,notes TEXT DEFAULT '{}');
CREATE TABLE authors(name TEXT,platform TEXT,info TEXT,PRIMARY KEY(name,platform));
CREATE TABLE analyses(item INT,ts TEXT,mode TEXT,model TEXT,output TEXT);
CREATE TABLE imports(digest TEXT PRIMARY KEY,ts TEXT,quantity INT);
CREATE TABLE reports(day TEXT,kind TEXT,content TEXT,PRIMARY KEY(day,kind));
