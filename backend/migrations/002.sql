UPDATE sources SET config='https://www.langchain.com/blog/rss.xml',etag=NULL,modified=NULL WHERE name='LangChain' AND config='https://blog.langchain.com/rss/';
CREATE INDEX ref_url ON refs(url);
CREATE INDEX item_time ON items(created DESC,id DESC);
CREATE INDEX runs_time ON runs(ts);
