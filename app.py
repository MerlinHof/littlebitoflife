#!/usr/bin/env python3
"""Little Bit of Life — secure, dependency-free SPA backend."""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
import urllib.parse
from email import policy
from email.parser import BytesParser
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
DATA = ROOT / "data"
DB_PATH = DATA / "littlebitoflife.db"
SECRET_PATH = DATA / ".secret_key"
PASSWORD_PATH = DATA / ".studio_password"
MAX_BODY = 48 * 1024 * 1024
LOGIN_LIMIT = 6
LOGIN_WINDOW = 15 * 60
COMMENT_LIMIT = 5
LIKE_LIMIT = 12
PUBLIC_WINDOW = 60 * 60
ATTEMPTS: dict[str, list[float]] = {}
ATTEMPT_LOCK = threading.Lock()


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def private_write(path: Path, value: str) -> None:
    path.write_text(value, encoding="utf-8")
    path.chmod(0o600)


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    rounds = 600_000
    key = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, rounds)
    return f"pbkdf2_sha256${rounds}${base64.urlsafe_b64encode(salt).decode()}${base64.urlsafe_b64encode(key).decode()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, rounds, salt, expected = encoded.split("$", 3)
        if algorithm != "pbkdf2_sha256": return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.urlsafe_b64decode(salt), int(rounds))
        return hmac.compare_digest(actual, base64.urlsafe_b64decode(expected))
    except (ValueError, TypeError):
        return False


def initialize() -> str | None:
    DATA.mkdir(parents=True, exist_ok=True)
    generated = None
    with connect() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS posts(
          id INTEGER PRIMARY KEY AUTOINCREMENT,slug TEXT NOT NULL UNIQUE,title TEXT NOT NULL,
          subtitle TEXT NOT NULL DEFAULT '',excerpt TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT 'journal',
          published_at TEXT NOT NULL,body TEXT NOT NULL,cover_image BLOB,cover_mime TEXT,
          is_published INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS gallery(
          id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,caption TEXT NOT NULL DEFAULT '',
          image BLOB NOT NULL,mime TEXT NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS playlists(
          id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,artist TEXT NOT NULL DEFAULT '',
          url TEXT NOT NULL DEFAULT '',mood TEXT NOT NULL DEFAULT '',cover_image BLOB,cover_mime TEXT,
          created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS article_images(
          id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER NOT NULL,
          image BLOB NOT NULL,mime TEXT NOT NULL,caption TEXT NOT NULL DEFAULT '',sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS comments(
          id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER NOT NULL,username TEXT NOT NULL,
          body TEXT NOT NULL,identity_hash TEXT NOT NULL,created_at TEXT NOT NULL,
          FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE);
        CREATE INDEX IF NOT EXISTS comments_post_created ON comments(post_id,created_at,id);
        CREATE TABLE IF NOT EXISTS likes(
          id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER NOT NULL,identity_hash TEXT NOT NULL,
          created_at TEXT NOT NULL,FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE,
          UNIQUE(post_id,identity_hash));
        CREATE TABLE IF NOT EXISTS user_blocks(
          identity_hash TEXT PRIMARY KEY,note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS rate_events(
          id INTEGER PRIMARY KEY AUTOINCREMENT,identity_hash TEXT NOT NULL,action TEXT NOT NULL,
          created_at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS rate_identity_action ON rate_events(identity_hash,action,created_at);
        """)
        columns={row[1] for row in conn.execute("PRAGMA table_info(posts)").fetchall()}
        if "author" not in columns:
            conn.execute("ALTER TABLE posts ADD COLUMN author TEXT NOT NULL DEFAULT 'Little Bit of Life'")
        if conn.execute("SELECT 1 FROM settings WHERE key='password_hash'").fetchone() is None:
            generated = secrets.token_urlsafe(12)
            conn.execute("INSERT INTO settings(key,value) VALUES('password_hash',?)", (hash_password(generated),))
            private_write(PASSWORD_PATH, generated + "\n")
        defaults={
          "brand_name":"Little Bit of Life",
          "reminder_title":"Today’s reminder",
          "reminder_body":"You don’t need to have\nit all figured out to\nmove forward.",
          "about_kicker":"Hello, lovely.",
          "about_body":"Little Bit of Life is an online scrapbook for thoughtful days — stories, photographs, small revelations, and reminders to notice what is already beautiful.\n\nIt is a home for slow mornings, half-finished notebooks, songs played on repeat, and the tiny details that make an ordinary day feel worth keeping.",
          "about_signature":"with love, from this little corner of the internet",
          "search_placeholder":"find a little thought...",
        }
        for key,value in defaults.items(): conn.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)",(key,value))
        conn.execute("UPDATE settings SET value='Today’s reminder' WHERE key='reminder_title' AND value='Today’s reminder ♡'")
        if conn.execute("SELECT 1 FROM settings WHERE key='example_markdown_v2'").fetchone() is None:
            examples={
              "Sunshine & Daydreams": """There’s something quietly magical about allowing your mind to wander. We are so often taught to measure a day by what we finish, but some of the loveliest hours refuse to become a checklist.

## A softer kind of attention

Daydreaming is not an empty space. It is where half-formed ideas meet old memories, where a passing patch of sunlight can become a whole new way of seeing the room.

> Collect moments, not things. Let the ordinary become enough.

I have been practicing a small ritual whenever the afternoon begins to feel hurried:

- open the window, even if only for a minute
- make something warm to drink
- put the phone somewhere out of reach
- notice **three tiny things** that would otherwise disappear

Sometimes it is the shadow of leaves on the wall. Sometimes it is the cold ring left by a glass, or the ridiculous bravery of a flower growing through pavement. None of it is productive, and that is precisely the gift.

### Permission to wander

Rest does not have to be earned. Curiosity does not need an outcome. You are allowed to follow a thought simply because it feels bright and alive.

The next time your attention floats away, try not to pull it back immediately. Ask where it wants to go. You may find a new idea waiting there—or only a peaceful minute, which is also more than enough.

*Here’s to keeping a little room in every day for wonder.*""",
              "Letters from Nowhere": """I keep postcards from places that no longer look quite the way I remember them. The ink fades, corners soften, and still each one opens a small door.

## What a letter can hold

A message does not need to report important news. It can carry the smell of rain on a station platform, a joke overheard at a café, or the exact pink of an evening sky.

**Write down what would otherwise vanish.** The details are the story.

- the song playing through a stranger’s headphones
- sugar dust on the little table
- a bicycle leaning against blue shutters
- the sentence you almost forgot to say

> Wish you were here is sometimes another way of saying: I noticed this, and I thought of you.

### A tiny correspondence ritual

Choose one person. Find a scrap of paper. Begin with *Today I saw…* and let the rest arrive without editing it into something impressive.

There is comfort in sending a physical trace of an ordinary afternoon. Long after the date has blurred, the handwriting still says: **I was here. You mattered to me here.**""",
              "The Art of Slowing Down": """For a long time, I treated rest like a prize at the end of a perfectly completed day. The trouble was that no day ever felt complete enough.

## Slowness is not failure

Moving gently can be an act of attention. It lets us hear what speed edits out: hunger, wonder, tiredness, the quiet beginning of an idea.

> A slower life is not a smaller life.

Lately I have been trying three experiments:

1. leaving ten empty minutes between plans
2. doing one household task without a podcast
3. eating breakfast before opening a screen

None of these changes are dramatic. **That is why they work.** They return a little texture to time.

### What becomes visible

When I stop rushing, I notice that the kettle has a different sound just before it boils. I notice which plants turn toward the morning and how much kinder my thoughts become after a walk.

The world does not always need us to catch up. Sometimes it is waiting for us to arrive.""",
              "College Life, Unfiltered": """College is often photographed as a sequence of golden afternoons: friends on lawns, tidy desks, coffee beside an open book. The real thing is brighter, stranger, and much messier.

## The beautiful middle

There are missed buses and intimidating syllabi. There are also midnight kitchen conversations, library windows glowing in winter, and the first time a difficult idea finally makes sense.

**Both versions belong in the story.**

- Ask the question even when your voice shakes.
- Keep snacks in your bag.
- Write the deadline somewhere you will actually see it.
- Call home before you are completely overwhelmed.

> You do not need to become your finished self by graduation.

### Things I wish I had known

Friendships can change without having been mistakes. A quiet weekend is not wasted. Office hours are for ordinary confused people, which means they are for you.

Most importantly, everyone else is improvising too. The imperfect days are not interruptions to college life; they **are** college life, and many of them will become the memories you keep.""",
            }
            for title,body in examples.items():
                conn.execute("UPDATE posts SET body=?,updated_at=? WHERE title=?",(body,now_iso(),title))
            conn.execute("INSERT INTO settings(key,value) VALUES('example_markdown_v2','1')")
        if conn.execute("SELECT COUNT(*) FROM playlists").fetchone()[0]==0:
            stamp=now_iso()
            conn.executemany("INSERT INTO playlists(title,artist,url,mood,created_at,updated_at) VALUES(?,?,?,?,?,?)",[
              ("cloudy-window mornings","Little Bit Radio","https://open.spotify.com/search/cloudy%20window%20morning","soft piano · indie folk · little daydreams",stamp,stamp),
              ("pink sunset study","Little Bit Radio","https://open.spotify.com/search/pink%20sunset%20study","bedroom pop · warm lo-fi · gentle focus",stamp,stamp),
              ("letters on the train","Little Bit Radio","https://open.spotify.com/search/letters%20on%20the%20train","acoustic hush · rainy streets · going somewhere",stamp,stamp),
            ])
    if not SECRET_PATH.exists(): private_write(SECRET_PATH, secrets.token_hex(32))
    return generated


def secret() -> bytes:
    return bytes.fromhex(SECRET_PATH.read_text().strip())


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def new_session() -> str:
    payload = json.dumps({"u":"studio","exp":int(time.time())+43200,"csrf":secrets.token_urlsafe(24)}, separators=(",",":")).encode()
    encoded = b64(payload)
    return encoded + "." + b64(hmac.new(secret(), encoded.encode(), hashlib.sha256).digest())


def session_from(header: str | None) -> dict | None:
    if not header: return None
    try:
        jar = SimpleCookie(); jar.load(header)
        encoded, signature = jar["studio_session"].value.split(".", 1)
        expected = b64(hmac.new(secret(), encoded.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(signature, expected): return None
        payload = json.loads(unb64(encoded))
        if payload.get("u") != "studio" or int(payload.get("exp", 0)) < time.time(): return None
        return payload
    except (KeyError, ValueError, json.JSONDecodeError):
        return None


def slugify(value: str) -> str:
    return (re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "untitled")[:90]


def unique_slug(conn: sqlite3.Connection, title: str, post_id: int | None = None) -> str:
    base = slugify(title)
    candidate = base
    number = 2
    while conn.execute("SELECT 1 FROM posts WHERE slug=? AND id<>?",(candidate,post_id or -1)).fetchone():
        suffix=f"-{number}"
        candidate=base[:100-len(suffix)]+suffix
        number += 1
    return candidate


def comment_dict(row: sqlite3.Row, private: bool=False) -> dict:
    data={"id":row["id"],"username":row["username"],"body":row["body"],"created_at":row["created_at"]}
    if private:
        data.update({"post_id":row["post_id"],"post_title":row["post_title"],"identity_hash":row["identity_hash"],"is_blocked":bool(row["is_blocked"])})
    return data


def parse_body(handler: BaseHTTPRequestHandler) -> tuple[dict[str,str], dict[str,tuple[str,str,bytes]]]:
    try: length = int(handler.headers.get("Content-Length", "0"))
    except ValueError: raise ValueError("Invalid request size.")
    if length > MAX_BODY: raise ValueError("Upload is larger than 16 MB.")
    raw = handler.rfile.read(length)
    content_type = handler.headers.get("Content-Type", "")
    fields: dict[str,str] = {}; files: dict[str,tuple[str,str,bytes]] = {}
    if content_type.startswith("application/json"):
        fields = {str(k):str(v) for k,v in json.loads(raw or b"{}").items()}
    elif content_type.startswith("multipart/form-data"):
        msg = BytesParser(policy=policy.default).parsebytes(f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode()+raw)
        for part in msg.iter_parts():
            name = part.get_param("name", header="content-disposition")
            if not name: continue
            payload = part.get_payload(decode=True) or b""
            if part.get_filename(): files[name] = (part.get_filename() or "upload", part.get_content_type(), payload)
            else: fields[name] = payload.decode("utf-8", "replace")
    else:
        fields = {k:v[-1] for k,v in urllib.parse.parse_qs(raw.decode("utf-8","replace"),keep_blank_values=True).items()}
    return fields, files


def image_file(file: tuple[str,str,bytes] | None) -> tuple[bytes,str] | None:
    if not file or not file[2]: return None
    _, supplied, data = file
    if len(data) > 12*1024*1024: raise ValueError("Images must be smaller than 12 MB.")
    detected = None
    if data.startswith(b"\xff\xd8\xff"): detected = "image/jpeg"
    elif data.startswith(b"\x89PNG\r\n\x1a\n"): detected = "image/png"
    elif data.startswith(b"RIFF") and data[8:12] == b"WEBP": detected = "image/webp"
    if not detected or supplied not in {"image/jpeg","image/png","image/webp","application/octet-stream"}:
        raise ValueError("Upload a valid JPEG, PNG, or WebP image.")
    return data, detected


def post_dict(row: sqlite3.Row, private: bool=False, conn: sqlite3.Connection | None=None) -> dict:
    data = {"id":row["id"],"slug":row["slug"],"title":row["title"],"subtitle":row["subtitle"],"excerpt":row["excerpt"],
            "category":row["category"],"published_at":row["published_at"],"body":row["body"],
            "author":row["author"],
            "is_published":bool(row["is_published"]),"has_image":bool(row["cover_image"]),
            "image_url":f'/api/media/post/{row["id"]}' if row["cover_image"] else None,
            "extra_images":[]}
    if conn is not None:
        images=conn.execute("SELECT id,caption,sort_order FROM article_images WHERE post_id=? ORDER BY sort_order,id",(row["id"],)).fetchall()
        data["extra_images"]=[{"id":item["id"],"caption":item["caption"],"image_url":f'/api/media/article-image/{item["id"]}'} for item in images]
    if not private: data.pop("is_published",None)
    return data


def playlist_dict(row: sqlite3.Row) -> dict:
    return {"id":row["id"],"title":row["title"],"artist":row["artist"],"url":row["url"],"mood":row["mood"],
            "created_at":row["created_at"],"has_image":bool(row["cover_image"]),"image_url":f'/api/media/playlist/{row["id"]}' if row["cover_image"] else None}


def public_settings(conn: sqlite3.Connection) -> dict:
    keys=("brand_name","reminder_title","reminder_body","about_kicker","about_body","about_signature","search_placeholder")
    return {key:(conn.execute("SELECT value FROM settings WHERE key=?",(key,)).fetchone() or [""])[0] for key in keys}


class Handler(BaseHTTPRequestHandler):
    server_version = "LittleBit/2.0"; sys_version = ""

    def log_message(self, fmt: str, *args: object) -> None:
        sys.stdout.write(f"[{self.log_date_time_string()}] {fmt % args}\n")

    def security_headers(self, content_type: str) -> None:
        self.send_header("Content-Type",content_type); self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("X-Frame-Options","DENY"); self.send_header("Referrer-Policy","strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy","camera=(), microphone=(), geolocation=()")
        self.send_header("Content-Security-Policy","default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'")

    def send_bytes(self,data:bytes,ctype:str,status:int=200,cache:str="no-store",cookie:str|None=None) -> None:
        self.send_response(status); self.security_headers(ctype); self.send_header("Cache-Control",cache)
        if cookie: self.send_header("Set-Cookie",cookie)
        self.send_header("Content-Length",str(len(data))); self.end_headers()
        if self.command != "HEAD": self.wfile.write(data)

    def send_json(self,value:object,status:int=200,cookie:str|None=None) -> None:
        self.send_bytes(json.dumps(value,ensure_ascii=False).encode(),"application/json; charset=utf-8",status,cookie=cookie)

    def fail(self,message:str,status:int=400) -> None: self.send_json({"ok":False,"error":message},status)
    def current_session(self) -> dict|None: return session_from(self.headers.get("Cookie"))
    def auth(self) -> dict|None:
        sess=self.current_session()
        if not sess: self.fail("Studio sign-in required.",401)
        return sess
    def csrf_ok(self,sess:dict)->bool: return hmac.compare_digest(str(sess.get("csrf","")),self.headers.get("X-CSRF-Token",""))

    def client_identity(self)->str:
        address=self.client_address[0]
        if os.environ.get("TRUST_PROXY")=="1":
            forwarded=self.headers.get("X-Forwarded-For","").split(",",1)[0].strip()
            if forwarded: address=forwarded[:64]
        material="\x1f".join((address,self.headers.get("User-Agent","")[:300],self.headers.get("Accept-Language","")[:120]))
        return hmac.new(secret(),material.encode("utf-8","replace"),hashlib.sha256).hexdigest()

    def public_csrf_ok(self)->bool:
        if self.headers.get("Sec-Fetch-Site","").lower()=="cross-site": return False
        origin=self.headers.get("Origin")
        if origin and urllib.parse.urlsplit(origin).netloc != self.headers.get("Host",""): return False
        try:
            jar=SimpleCookie(); jar.load(self.headers.get("Cookie", "")); cookie=jar["public_csrf"].value
        except KeyError: return False
        return bool(cookie) and hmac.compare_digest(cookie,self.headers.get("X-Public-CSRF", ""))

    def public_cookie(self,token:str)->str:
        secure_flag="; Secure" if os.environ.get("COOKIE_SECURE")=="1" else ""
        return f"public_csrf={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=7200{secure_flag}"

    def public_rate_ok(self,conn:sqlite3.Connection,identity:str,action:str,limit:int)->bool:
        cutoff=int(time.time())-PUBLIC_WINDOW
        conn.execute("DELETE FROM rate_events WHERE created_at<?",(cutoff-86400,))
        count=conn.execute("SELECT COUNT(*) FROM rate_events WHERE identity_hash=? AND action=? AND created_at>=?",(identity,action,cutoff)).fetchone()[0]
        if count>=limit: return False
        conn.execute("INSERT INTO rate_events(identity_hash,action,created_at) VALUES(?,?,?)",(identity,action,int(time.time())))
        return True

    def do_HEAD(self)->None: self.do_GET()

    def do_GET(self)->None:
        parsed=urllib.parse.urlsplit(self.path); path=urllib.parse.unquote(parsed.path)
        if path=="/api/posts":
            with connect() as conn: rows=conn.execute("SELECT * FROM posts WHERE is_published=1 ORDER BY published_at DESC,id DESC").fetchall()
            return self.send_json({"posts":[post_dict(r) for r in rows]})
        if path.startswith("/api/posts/"):
            slug=path[len("/api/posts/"):].strip("/")
            identity=self.client_identity(); token=secrets.token_urlsafe(24)
            with connect() as conn:
                row=conn.execute("SELECT * FROM posts WHERE slug=? AND is_published=1",(slug,)).fetchone()
                related=conn.execute("SELECT * FROM posts WHERE is_published=1 AND slug<>? ORDER BY published_at DESC LIMIT 3",(slug,)).fetchall()
                if not row: return self.fail("Story not found.",404)
                post=post_dict(row,conn=conn); related_data=[post_dict(r) for r in related]
                comments=conn.execute("SELECT id,username,body,created_at FROM comments WHERE post_id=? ORDER BY created_at,id",(row["id"],)).fetchall()
                like_count=conn.execute("SELECT COUNT(*) FROM likes WHERE post_id=?",(row["id"],)).fetchone()[0]
                liked=conn.execute("SELECT 1 FROM likes WHERE post_id=? AND identity_hash=?",(row["id"],identity)).fetchone() is not None
            return self.send_json({"post":post,"related":related_data,"comments":[comment_dict(item) for item in comments],"like_count":like_count,"liked":liked,"public_csrf":token},cookie=self.public_cookie(token))
        if path=="/api/gallery":
            with connect() as conn: rows=conn.execute("SELECT id,title,caption,created_at FROM gallery ORDER BY created_at DESC,id DESC").fetchall()
            return self.send_json({"gallery":[{**dict(r),"image_url":f'/api/media/gallery/{r["id"]}'} for r in rows]})
        if path=="/api/site":
            with connect() as conn:
                settings=public_settings(conn)
                playlists=conn.execute("SELECT * FROM playlists ORDER BY created_at DESC,id DESC").fetchall()
            return self.send_json({"settings":settings,"playlists":[playlist_dict(row) for row in playlists]})
        if path=="/api/studio/bootstrap":
            sess=self.current_session()
            if not sess: return self.send_json({"authenticated":False})
            with connect() as conn:
                posts=conn.execute("SELECT * FROM posts ORDER BY published_at DESC,id DESC").fetchall()
                gallery=conn.execute("SELECT id,title,caption,created_at FROM gallery ORDER BY id DESC").fetchall()
                playlists=conn.execute("SELECT * FROM playlists ORDER BY created_at DESC,id DESC").fetchall()
                settings=public_settings(conn)
                post_data=[post_dict(r,True,conn) for r in posts]
                comments=conn.execute("SELECT c.*,p.title post_title,EXISTS(SELECT 1 FROM user_blocks b WHERE b.identity_hash=c.identity_hash) is_blocked FROM comments c JOIN posts p ON p.id=c.post_id ORDER BY c.created_at DESC,c.id DESC").fetchall()
                blocks=conn.execute("SELECT identity_hash,note,created_at FROM user_blocks ORDER BY created_at DESC").fetchall()
            return self.send_json({"authenticated":True,"csrf":sess["csrf"],"posts":post_data,
                "gallery":[{**dict(r),"image_url":f'/api/media/gallery/{r["id"]}'} for r in gallery],
                "playlists":[playlist_dict(row) for row in playlists],"settings":settings,
                "comments":[comment_dict(row,True) for row in comments],"blocks":[dict(row) for row in blocks]})
        if path.startswith("/api/media/post/"): return self.media("post",path.rsplit("/",1)[-1])
        if path.startswith("/api/media/gallery/"): return self.media("gallery",path.rsplit("/",1)[-1])
        if path.startswith("/api/media/playlist/"): return self.media("playlist",path.rsplit("/",1)[-1])
        if path.startswith("/api/media/article-image/"): return self.media("article-image",path.rsplit("/",1)[-1])
        if path.startswith("/static/"): return self.static(path[len("/static/"):])
        if path=="/favicon.ico": return self.static("favicon.svg")
        return self.index()

    def index(self)->None:
        path=STATIC/"index.html"
        if not path.exists(): return self.fail("App shell missing.",500)
        self.send_bytes(path.read_bytes(),"text/html; charset=utf-8",cache="no-cache")

    def static(self,name:str)->None:
        if not re.fullmatch(r"[A-Za-z0-9._-]+",name): return self.fail("Not found.",404)
        path=STATIC/name
        if not path.is_file(): return self.fail("Not found.",404)
        self.send_bytes(path.read_bytes(),mimetypes.guess_type(path.name)[0] or "application/octet-stream",cache="public,max-age=3600")

    def media(self,kind:str,raw_id:str)->None:
        if not raw_id.isdigit(): return self.fail("Not found.",404)
        with connect() as conn:
            if kind=="post": row=conn.execute("SELECT cover_image data,cover_mime mime FROM posts WHERE id=?",(int(raw_id),)).fetchone()
            elif kind=="gallery": row=conn.execute("SELECT image data,mime FROM gallery WHERE id=?",(int(raw_id),)).fetchone()
            elif kind=="playlist": row=conn.execute("SELECT cover_image data,cover_mime mime FROM playlists WHERE id=?",(int(raw_id),)).fetchone()
            else: row=conn.execute("SELECT image data,mime FROM article_images WHERE id=?",(int(raw_id),)).fetchone()
        if not row or not row["data"]: return self.fail("Not found.",404)
        self.send_bytes(row["data"],row["mime"],cache="public,max-age=86400")

    def do_POST(self)->None:
        path=urllib.parse.urlsplit(self.path).path
        public_match=re.fullmatch(r"/api/posts/([a-z0-9-]+)/(comments|like)",path)
        if public_match:
            try: request_size=int(self.headers.get("Content-Length","0"))
            except ValueError: return self.fail("Invalid request size.",400)
            if request_size>8192: return self.fail("That little note is much too large.",413)
        try: fields,files=parse_body(self)
        except (ValueError,json.JSONDecodeError) as exc: return self.fail(str(exc),413)
        if public_match:
            if not self.headers.get("Content-Type","").startswith("application/json"): return self.fail("Please send this note as JSON.",415)
            if not self.public_csrf_ok(): return self.fail("This page token has drifted away. Refresh and try again.",403)
            if public_match.group(2)=="comments": return self.save_comment(public_match.group(1),fields)
            return self.save_like(public_match.group(1))
        if path=="/api/studio/login": return self.login(fields)
        sess=self.auth()
        if not sess: return
        if not self.csrf_ok(sess): return self.fail("Your studio session expired. Refresh and try again.",403)
        if path=="/api/studio/logout": return self.send_json({"ok":True},cookie="studio_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0")
        if path=="/api/studio/posts": return self.save_post(fields,files)
        if path=="/api/studio/gallery": return self.save_gallery(fields,files)
        if path=="/api/studio/playlists": return self.save_playlist(fields,files)
        if path=="/api/studio/settings": return self.save_settings(fields)
        if path=="/api/studio/blocks": return self.save_block(fields)
        self.fail("Not found.",404)

    def do_DELETE(self)->None:
        path=urllib.parse.urlsplit(self.path).path; sess=self.auth()
        if not sess: return
        if not self.csrf_ok(sess): return self.fail("Your studio session expired. Refresh and try again.",403)
        match=re.fullmatch(r"/api/studio/posts/(\d+)",path)
        if match:
            with connect() as conn: conn.execute("DELETE FROM posts WHERE id=?",(int(match.group(1)),))
            return self.send_json({"ok":True})
        match=re.fullmatch(r"/api/studio/gallery/(\d+)",path)
        if match:
            with connect() as conn: conn.execute("DELETE FROM gallery WHERE id=?",(int(match.group(1)),))
            return self.send_json({"ok":True})
        match=re.fullmatch(r"/api/studio/playlists/(\d+)",path)
        if match:
            with connect() as conn: conn.execute("DELETE FROM playlists WHERE id=?",(int(match.group(1)),))
            return self.send_json({"ok":True})
        match=re.fullmatch(r"/api/studio/article-images/(\d+)",path)
        if match:
            with connect() as conn: conn.execute("DELETE FROM article_images WHERE id=?",(int(match.group(1)),))
            return self.send_json({"ok":True})
        match=re.fullmatch(r"/api/studio/comments/(\d+)",path)
        if match:
            with connect() as conn: conn.execute("DELETE FROM comments WHERE id=?",(int(match.group(1)),))
            return self.send_json({"ok":True})
        match=re.fullmatch(r"/api/studio/blocks/([a-f0-9]{64})",path)
        if match:
            with connect() as conn: conn.execute("DELETE FROM user_blocks WHERE identity_hash=?",(match.group(1),))
            return self.send_json({"ok":True})
        self.fail("Not found.",404)

    def login(self,fields:dict[str,str])->None:
        ip=self.client_address[0]; timestamp=time.time()
        with ATTEMPT_LOCK:
            attempts=[x for x in ATTEMPTS.get(ip,[]) if timestamp-x<LOGIN_WINDOW]; ATTEMPTS[ip]=attempts
            if len(attempts)>=LOGIN_LIMIT: return self.fail("Too many attempts. Wait fifteen minutes.",429)
        with connect() as conn: stored=conn.execute("SELECT value FROM settings WHERE key='password_hash'").fetchone()[0]
        if not verify_password(fields.get("password",""),stored):
            with ATTEMPT_LOCK: ATTEMPTS[ip].append(timestamp)
            time.sleep(.35); return self.fail("That password wasn’t quite right.",401)
        with ATTEMPT_LOCK: ATTEMPTS.pop(ip,None)
        token=new_session(); secure="; Secure" if os.environ.get("COOKIE_SECURE")=="1" else ""
        self.send_json({"ok":True},cookie=f"studio_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200{secure}")

    def save_comment(self,slug:str,fields:dict[str,str])->None:
        username=" ".join(fields.get("username","").split())[:30]
        body=fields.get("body","").replace("\r\n","\n").replace("\r","\n").strip()
        if not re.fullmatch(r"[^\W_][\w .'-]{1,29}",username,re.UNICODE):
            return self.fail("Choose a name with 2–30 letters, numbers, spaces, dots, dashes, or apostrophes.",400)
        if any(word in username.lower() for word in ("little bit of life","administrator","moderator","studio")):
            return self.fail("That name is reserved for the journal.",400)
        if len(body)<2 or len(body)>1000 or any(ord(char)<32 and char not in "\n\t" for char in body):
            return self.fail("Your note should be between 2 and 1,000 gentle characters.",400)
        identity=self.client_identity()
        try:
            with connect() as conn:
                conn.execute("BEGIN IMMEDIATE")
                if conn.execute("SELECT 1 FROM user_blocks WHERE identity_hash=?",(identity,)).fetchone():
                    return self.fail("This visitor cannot leave new notes.",403)
                post=conn.execute("SELECT id FROM posts WHERE slug=? AND is_published=1",(slug,)).fetchone()
                if not post: return self.fail("Story not found.",404)
                if not self.public_rate_ok(conn,identity,"comment",COMMENT_LIMIT):
                    return self.fail("Your pen needs a rest—please wait before leaving another note.",429)
                cursor=conn.execute("INSERT INTO comments(post_id,username,body,identity_hash,created_at) VALUES(?,?,?,?,?)",(post["id"],username,body,identity,now_iso()))
                row=conn.execute("SELECT id,username,body,created_at FROM comments WHERE id=?",(cursor.lastrowid,)).fetchone()
            self.send_json({"ok":True,"comment":comment_dict(row)})
        except sqlite3.Error: self.fail("That note could not be tucked in just now.",400)

    def save_like(self,slug:str)->None:
        identity=self.client_identity()
        try:
            with connect() as conn:
                conn.execute("BEGIN IMMEDIATE")
                if conn.execute("SELECT 1 FROM user_blocks WHERE identity_hash=?",(identity,)).fetchone():
                    return self.fail("This visitor cannot add new hearts.",403)
                post=conn.execute("SELECT id FROM posts WHERE slug=? AND is_published=1",(slug,)).fetchone()
                if not post: return self.fail("Story not found.",404)
                existing=conn.execute("SELECT 1 FROM likes WHERE post_id=? AND identity_hash=?",(post["id"],identity)).fetchone()
                if not self.public_rate_ok(conn,identity,"like",LIKE_LIMIT):
                    return self.fail("That is a whole bouquet of hearts—please wait a while.",429)
                if existing:
                    conn.execute("DELETE FROM likes WHERE post_id=? AND identity_hash=?",(post["id"],identity))
                    liked=False
                else:
                    conn.execute("INSERT INTO likes(post_id,identity_hash,created_at) VALUES(?,?,?)",(post["id"],identity,now_iso()))
                    liked=True
                count=conn.execute("SELECT COUNT(*) FROM likes WHERE post_id=?",(post["id"],)).fetchone()[0]
            self.send_json({"ok":True,"liked":liked,"like_count":count})
        except sqlite3.Error: self.fail("That heart could not land just now.",400)

    def save_block(self,fields:dict[str,str])->None:
        identity=fields.get("identity_hash","").strip().lower()
        note=fields.get("note","Blocked from studio moderation").strip()[:180]
        if not re.fullmatch(r"[a-f0-9]{64}",identity): return self.fail("Invalid visitor identity.",400)
        try:
            with connect() as conn:
                conn.execute("INSERT INTO user_blocks(identity_hash,note,created_at) VALUES(?,?,?) ON CONFLICT(identity_hash) DO UPDATE SET note=excluded.note",(identity,note,now_iso()))
            self.send_json({"ok":True})
        except sqlite3.Error as exc: self.fail(str(exc),400)

    def save_post(self,fields:dict[str,str],files:dict[str,tuple[str,str,bytes]])->None:
        try:
            title=fields.get("title","").strip()[:120]; excerpt=fields.get("excerpt","").strip()[:320]; body=fields.get("body","").strip(); date=fields.get("published_at","")[:10]
            dt.date.fromisoformat(date)
            if not title or not excerpt or not body: raise ValueError("Title, excerpt, and article body are required.")
            post_id=int(fields["id"]) if fields.get("id","").isdigit() else None; image=image_file(files.get("image"))
            with connect() as conn:
                slug=unique_slug(conn,title,post_id)
                vals=(title,slug,fields.get("subtitle","").strip()[:180],excerpt,fields.get("category","journal").strip()[:50] or "journal",date,body,fields.get("author","Little Bit of Life").strip()[:100] or "Little Bit of Life",1 if fields.get("is_published")=="1" else 0,now_iso())
                if post_id:
                    conn.execute("UPDATE posts SET title=?,slug=?,subtitle=?,excerpt=?,category=?,published_at=?,body=?,author=?,is_published=?,updated_at=? WHERE id=?",vals+(post_id,))
                    if image: conn.execute("UPDATE posts SET cover_image=?,cover_mime=? WHERE id=?",(image[0],image[1],post_id))
                else:
                    cursor=conn.execute("INSERT INTO posts(title,slug,subtitle,excerpt,category,published_at,body,author,is_published,updated_at,created_at,cover_image,cover_mime) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",vals+(now_iso(),image[0] if image else None,image[1] if image else None))
                    post_id=cursor.lastrowid
                for order in range(1,5):
                    extra=image_file(files.get(f"extra_image_{order}"))
                    if extra:
                        caption=fields.get(f"extra_caption_{order}","").strip()[:180]
                        conn.execute("INSERT INTO article_images(post_id,image,mime,caption,sort_order,created_at) VALUES(?,?,?,?,?,?)",(post_id,extra[0],extra[1],caption,order,now_iso()))
            self.send_json({"ok":True,"slug":slug})
        except (ValueError,sqlite3.Error) as exc: self.fail(str(exc),400)

    def save_gallery(self,fields:dict[str,str],files:dict[str,tuple[str,str,bytes]])->None:
        try:
            title=fields.get("title","").strip()[:100]; image=image_file(files.get("image"))
            if not title or not image: raise ValueError("A title and image are required.")
            with connect() as conn: conn.execute("INSERT INTO gallery(title,caption,image,mime,created_at) VALUES(?,?,?,?,?)",(title,fields.get("caption","").strip()[:180],image[0],image[1],now_iso()))
            self.send_json({"ok":True})
        except (ValueError,sqlite3.Error) as exc: self.fail(str(exc),400)

    def save_playlist(self,fields:dict[str,str],files:dict[str,tuple[str,str,bytes]])->None:
        try:
            title=fields.get("title","").strip()[:120]; artist=fields.get("artist","").strip()[:120]
            url=fields.get("url","").strip()[:500]; mood=fields.get("mood","").strip()[:180]
            if not title: raise ValueError("A song or playlist title is required.")
            if url and not re.match(r"^https?://",url,re.I): raise ValueError("The listening link must start with http:// or https://.")
            item_id=int(fields["id"]) if fields.get("id","").isdigit() else None; image=image_file(files.get("image")); stamp=now_iso()
            with connect() as conn:
                if item_id:
                    conn.execute("UPDATE playlists SET title=?,artist=?,url=?,mood=?,updated_at=? WHERE id=?",(title,artist,url,mood,stamp,item_id))
                    if image: conn.execute("UPDATE playlists SET cover_image=?,cover_mime=? WHERE id=?",(image[0],image[1],item_id))
                else:
                    conn.execute("INSERT INTO playlists(title,artist,url,mood,cover_image,cover_mime,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",(title,artist,url,mood,image[0] if image else None,image[1] if image else None,stamp,stamp))
            self.send_json({"ok":True})
        except (ValueError,sqlite3.Error) as exc: self.fail(str(exc),400)

    def save_settings(self,fields:dict[str,str])->None:
        try:
            values={
              "reminder_title":fields.get("reminder_title","Today’s reminder").strip()[:80] or "Today’s reminder",
              "reminder_body":fields.get("reminder_body","").replace("\r\n","\n").replace("\r","\n").strip()[:240],
              "about_kicker":fields.get("about_kicker","Hello, lovely.").strip()[:100] or "Hello, lovely.",
              "about_body":fields.get("about_body","").replace("\r\n","\n").replace("\r","\n").strip()[:900],
              "about_signature":fields.get("about_signature","").strip()[:140],
              "search_placeholder":fields.get("search_placeholder","find a little thought...").strip()[:80] or "find a little thought...",
            }
            if not values["reminder_body"] or not values["about_body"] or not values["about_signature"]: raise ValueError("The little detail fields cannot be empty.")
            with connect() as conn:
                for key,value in values.items(): conn.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",(key,value))
            self.send_json({"ok":True,"settings":values})
        except (ValueError,sqlite3.Error) as exc: self.fail(str(exc),400)


def main()->None:
    generated=initialize(); host=os.environ.get("BIND_HOST","127.0.0.1"); port=int(os.environ.get("PORT","8004"))
    print(f"\n  Little Bit of Life: http://{host}:{port}\n  Studio:            http://{host}:{port}/studio")
    print(f"  New studio password: {generated}" if generated else f"  Studio password: {PASSWORD_PATH}")
    print("  Press Ctrl+C to stop.\n")
    server=ThreadingHTTPServer((host,port),Handler)
    try: server.serve_forever()
    except KeyboardInterrupt: print("\nStopped.")
    finally: server.server_close()


if __name__=="__main__": main()
