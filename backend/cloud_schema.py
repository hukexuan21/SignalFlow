"""Strict, public-only input contract. Drive files have no permission to set flags or scores."""

from datetime import datetime, timedelta
import json, re
from typing import Literal
from urllib.parse import urlsplit
from pydantic import BaseModel, ConfigDict, Field, model_validator
from .db import BJ, ROOT
from .net import clean_url
from .collectors import stamp, plain, publisher_link

CATALOG = json.loads((ROOT / "integrations/cloud-sources.json").read_text("utf8"))
SOURCES = {(s["kind"], s["config"]): s["name"] for s in CATALOG}
YT = "https://www.youtube.com/feeds/videos.xml?channel_id="
UUID = r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"


def identify(kind, config):
    if (kind, config) in SOURCES:
        return SOURCES[(kind, config)]
    if (
        kind == "rss"
        and config.startswith(YT)
        and re.fullmatch(r"UC[\w-]{22}", config[len(YT) :], re.ASCII)
    ):
        return "YouTube · " + config[len(YT) :]
    if (
        kind == "github"
        and re.fullmatch(r"(release|repo):[\w-]+/[\w.-]+", config, re.ASCII)
        and config.split("/")[1].strip(".")
    ):
        return config
    raise ValueError("Unknown source")


class Strict(BaseModel):
    model_config = ConfigDict(
        extra="forbid", strict=True, str_max_length=5000, allow_inf_nan=False
    )


class Header(Strict):
    schema_version: Literal["signalflow/1"] = Field(alias="schema")
    id: str = Field(pattern=UUID)
    at: str

    def time(self):
        t = datetime.fromisoformat(self.at)
        if not t.tzinfo or t > datetime.now(BJ) + timedelta(minutes=5) or t.year < 2020:
            raise ValueError("Invalid time")
        return t.astimezone(BJ).isoformat(timespec="milliseconds")


class Result(Strict):
    kind: str
    config: str
    status: Literal["ok", "partial", "error"]
    error: str = Field(
        pattern=r"^(|HTTP_[0-9]{3}|TIMEOUT|NETWORK|BUDGET|SIZE|FORMAT|EMPTY|INVALID_ITEMS|WRITE)$"
    )
    requests: int = Field(ge=0, le=60)
    skipped: int = Field(ge=0, le=20)

    @model_validator(mode="after")
    def validate_source(self):
        identify(self.kind, self.config)
        if (self.status == "ok") == bool(self.error):
            raise ValueError("Bad status")
        return self


class Entry(Strict):
    title: str = Field(max_length=320)
    url: str
    summary: str | None = None
    published: str | int | None = None
    author: str | None = None
    tags: list[str] = Field(default_factory=list, max_length=15)
    reactions: int | None = None
    comments: int | None = None
    minutes: int | None = None
    stars: int | None = None
    forks: int | None = None
    archived: bool | None = None
    license: str | None = None
    lang: str | None = None
    home: str | None = None
    discussion: str | None = None
    pushed: str | None = None
    updated: str | None = None

    def raw(self, kind, config, source):
        url = clean_url(self.url)
        u = urlsplit(url)
        if not plain(self.title) or any(
            x is not None and not 0 <= x <= 10**10
            for x in (
                self.stars,
                self.forks,
                self.minutes,
                self.reactions,
                self.comments,
            )
        ):
            raise ValueError("Invalid record")
        base = dict(
            title=self.title,
            url=url,
            original_url=self.url,
            kind=kind,
            source=source,
            author=self.author,
            summary=self.summary,
            tags=self.tags,
            published=self.published,
            official=False,
        )
        if kind == "github":
            if u.hostname != "github.com" or u.scheme != "https":
                raise ValueError("GitHub URL")
            if config.startswith("release:"):
                if not u.path.lower().startswith(
                    "/" + config[8:].lower() + "/releases/tag/"
                ):
                    raise ValueError("Release URL")
            else:
                if (
                    (
                        config.startswith("active:org:")
                        and u.path.split("/")[1].lower() != config[11:].lower()
                    )
                    or not re.fullmatch(r"/[\w-]+/[\w.-]+", u.path)
                    or self.title != u.path[1:]
                    or (
                        config.startswith("repo:")
                        and config[5:].lower() != self.title.lower()
                    )
                ):
                    raise ValueError("Repository URL")
                if (
                    self.home
                    and clean_url(self.home)
                    != "https://github.com/" + self.title.split("/")[0]
                ):
                    raise ValueError("Owner URL")
                base.update(
                    stars=self.stars,
                    forks=self.forks,
                    lang=self.lang,
                    home=self.home,
                    license=self.license,
                    pushed=stamp(self.pushed),
                    updated=stamp(self.updated),
                    archived=self.archived,
                )
                if self.stars is None:
                    base.pop("stars")
        elif kind == "arxiv":
            if u.hostname != "arxiv.org" or not u.path.startswith("/abs/"):
                raise ValueError("arXiv URL")
        elif kind == "dev":
            if u.hostname != "dev.to":
                raise ValueError("DEV URL")
            base.update(
                reactions=self.reactions, comments=self.comments, minutes=self.minutes
            )
        elif kind == "hn":
            if not re.fullmatch(
                r"https://news\.ycombinator\.com/item\?id=\d+", self.discussion or ""
            ):
                raise ValueError("HN thread")
            base.update(
                discussion=self.discussion,
                reactions=self.reactions,
                comments=self.comments,
            )
        elif kind == "rss":
            if config.startswith(YT):
                if (
                    u.hostname != "www.youtube.com"
                    or u.scheme != "https"
                    or not (
                        (u.path == "/watch" and re.fullmatch(r"v=[\w-]{11}", u.query))
                        or re.fullmatch(r"/(?:shorts|live)/[\w-]{11}", u.path)
                    )
                ):
                    raise ValueError("Video URL")
            else:
                base["official"] = publisher_link(config, url)
        return base


class Batch(Header, Result):
    run: str = Field(pattern=UUID)
    items: list[Entry] = Field(max_length=20)

    def records(self):
        if (self.status == "error" and self.items) or len(
            self.items
        ) + self.skipped > 20:
            raise ValueError("Invalid count")
        return [
            x.raw(self.kind, self.config, identify(self.kind, self.config))
            for x in self.items
        ]


class Summary(Result):
    delta: int = Field(ge=0, le=20)


class Log(Header):
    requests: int = Field(ge=0, le=60)
    ms: int = Field(ge=0, le=360000)
    pending: int = Field(ge=0, le=26)
    results: list[Summary] = Field(max_length=26)

    @model_validator(mode="after")
    def consistent_run(self):
        keys = {(r.kind, r.config) for r in self.results}
        if (
            len(keys) != len(self.results)
            or len(keys) + self.pending > 26
            or sum(r.requests for r in self.results) != self.requests
            or any(
                r.delta + r.skipped > 20
                or (r.status == "error" and r.error != "WRITE" and r.delta)
                for r in self.results
            )
        ):
            raise ValueError("Inconsistent run log")
        return self
