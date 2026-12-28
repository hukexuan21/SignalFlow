# Data sources · Draft

|Adapter|Default / supported config|Scope per poll|
|---|---|---|
|[GitHub Search](https://docs.github.com/en/rest/search/search)|topic:ai stars:>100, user:NAME, org:NAME, active:QUERY, created:>{week}, repo:owner/repo, release:owner/repo|First 20 matching repositories, one specified repository or eight releases|
|[Hacker News](https://github.com/HackerNews/API)|top, best, new, show|First ten IDs and their available stories. Links include the HN thread when available|
|[DEV](https://developers.forem.com/api/v1)|ai, agents, programming or another tag|Up to 18 articles|
|[arXiv](https://info.arxiv.org/help/api/tou.html)|cat:cs.AI, all:agent, all:LLM, all:multimodal, all:automation, all:recommender|Up to 12 results, one request at a time, delay at least 3.2 seconds|
|RSS / Atom|Public HTTPS feed URL or OPML|Up to 20 entries per supported format. ETag and Last-Modified when available|

## Built-in subscriptions

- [GitHub Blog](https://github.blog/feed/)
- [Hugging Face](https://huggingface.co/blog/feed.xml)
- [Cloudflare](https://blog.cloudflare.com/rss/)
- [Microsoft Research](https://www.microsoft.com/en-us/research/feed/)
- [DeepMind](https://deepmind.google/blog/rss.xml)
- [Google Developers](https://developers.googleblog.com/feeds/posts/default)
- [LangChain](https://www.langchain.com/blog/rss.xml)
- [Vercel](https://vercel.com/atom)
- [OpenAI](https://openai.com/news/rss.xml)
- [Cursor](https://cursor.com/atom.xml)

Availability is measured on the user's network. The last delivery check parsed the listed feeds except OpenAI, which timed out. LangChain was partial because an entry lacked a title. Cursor returned older posts. Google Developers omitted publication timestamps. No publication date is inferred from collection time. GitHub push time, commit metadata and repository creation are distinct. The snapshot table records one latest observation per repository per Beijing day. Missing 7/30-day observations remain blank. Repository data and licensing cues need verification at the original source.

Anthropic, Meta AI and DeepSeek returned web pages without a verified working feed in this check. xAI returned HTTP 403. No blocked pages were bypassed. X, Reddit, YouTube, Medium, Substack, Zhihu, Xiaohongshu, Bilibili, WeChat public accounts and Juejin have manual intake only in this release. Use an authorized public feed or an explicit link/file import where permitted. No social account authorization has been configured.

## Operations

Enable a paused preset in Sources, then use its refresh action to test and store actual results. Editing a configuration resets the previous validators. 403/429 are reported as limited. Transport and 5xx failures back off for one and two seconds between at most three attempts. The socket timeout is nine seconds per operation, and the body cap is 4 MiB. An empty or invalid feed is reported as a failure. A conditional 304 is a successful unchanged fetch. Partial batches retain valid entries but do not advance validators or the complete success timestamp. Newly observed original URLs are stored alongside canonical links. Earlier records that have not been seen again retain canonical links only. Latest counts show inserted / parsed. A skipped duplicate may also be an update to existing metadata. A successful collector does not prove completeness.

Automatic polling defaults to 180 minutes while running. Do not run multiple scheduler processes. No secrets, paid services, private pages or session cookies are required.

For legacy DEV or HN records without a raw link, run python scripts/recheck.py from the checkout with the project environment active. This makes public requests for up to 50 eligible records. The default is read-only. The --apply flag fills null fields only after both author and normalized URL match. A new observation cannot recreate missing historical parameters. Investigate redirects separately.
