"use strict";

const state = {
  posts: [],
  gallery: [],
  studioPosts: [],
  studioGallery: [],
  playlists: [],
  studioPlaylists: [],
  studioComments: [],
  studioBlocks: [],
  settings: { brand_name: "Little Bit of Life", reminder_title: "Today’s reminder", reminder_body: "You don’t need to have\nit all figured out to\nmove forward.", about_kicker: "Hello, lovely.", about_body: "Little Bit of Life is an online scrapbook for thoughtful days — stories, photographs, small revelations, and reminders to notice what is already beautiful.\n\nIt is a home for slow mornings, half-finished notebooks, songs played on repeat, and the tiny details that make an ordinary day feel worth keeping.", about_signature: "with love, from this little corner of the internet", search_placeholder: "find a little thought..." },
  csrf: "",
  publicCsrf: "",
  commenterName: "",
  authenticated: false,
  routeVersion: 0,
};

const view = document.querySelector("#view");
const shell = document.querySelector("#app-shell");
const toastBox = document.querySelector("#toast");

const escapeHTML = (value = "") => String(value).replace(/[&<>'"]/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
}[char]));

function inlineMarkdown(value) {
  return escapeHTML(value)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>");
}

function markdownToHTML(source = "") {
  const lines = String(source).replace(/\r\n?/g, "\n").split("\n");
  const out = []; let paragraph = []; let list = ""; let code = false; let codeLines = [];
  const flushParagraph = () => { if (paragraph.length) { out.push(`<p>${paragraph.map(inlineMarkdown).join("<br>")}</p>`); paragraph = []; } };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = ""; } };
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      flushParagraph(); closeList();
      if (code) { out.push(`<pre><code>${escapeHTML(codeLines.join("\n"))}</code></pre>`); codeLines = []; }
      code = !code; continue;
    }
    if (code) { codeLines.push(line); continue; }
    if (!line.trim()) { flushParagraph(); closeList(); continue; }
    const heading = line.match(/^(#{1,3})\s+(.+)/);
    if (heading) { flushParagraph(); closeList(); const level = heading[1].length + 1; out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`); continue; }
    const quote = line.match(/^>\s?(.*)/);
    if (quote) { flushParagraph(); closeList(); out.push(`<blockquote>${inlineMarkdown(quote[1])}</blockquote>`); continue; }
    const unordered = line.match(/^[-*]\s+(.+)/); const ordered = line.match(/^\d+\.\s+(.+)/);
    if (unordered || ordered) {
      flushParagraph(); const wanted = ordered ? "ol" : "ul";
      if (list !== wanted) { closeList(); out.push(`<${wanted}>`); list = wanted; }
      out.push(`<li>${inlineMarkdown((ordered || unordered)[1])}</li>`); continue;
    }
    paragraph.push(line);
  }
  if (codeLines.length) out.push(`<pre><code>${escapeHTML(codeLines.join("\n"))}</code></pre>`);
  flushParagraph(); closeList(); return out.join("");
}

const shortDate = (value) => {
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

const longDate = (value) => {
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
};

const commentDateTime = (value) => {
  const raw = String(value || "").trim();
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(normalized) ? normalized : `${normalized}Z`);
  return Number.isNaN(date.valueOf()) ? raw : date.toLocaleString("en-GB", { day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" });
};

async function api(url, options = {}) {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({ error: "The server sent an unexpected response." }));
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function toast(message, tone = "success") {
  toastBox.textContent = message;
  toastBox.dataset.tone = tone;
  toastBox.classList.add("show");
  window.clearTimeout(toastBox.timer);
  toastBox.timer = window.setTimeout(() => toastBox.classList.remove("show"), 3200);
}

function applySiteSettings() {
  const settings = state.settings;
  const brand = document.querySelector("#brand-name");
  const name = settings.brand_name || "Little Bit of Life";
  brand.textContent = "";
  const split = name.toLowerCase().lastIndexOf(" of ");
  if (split > 0) {
    brand.append(document.createTextNode(name.slice(0, split)));
    const line = document.createElement("em");
    line.textContent = name.slice(split + 1);
    brand.append(line);
  } else brand.textContent = name;
  document.querySelector("#reminder-title").textContent = settings.reminder_title || "Today’s reminder ♡";
  const reminder = document.querySelector("#reminder-body");
  reminder.textContent = "";
  String(settings.reminder_body || "").split("\n").forEach((line, index) => {
    if (index) reminder.append(document.createElement("br"));
    reminder.append(document.createTextNode(line));
  });
  document.querySelector("#site-search").placeholder = settings.search_placeholder || "find a little thought...";
  document.title = name;
}

function setView(markup, mode = "public") {
  document.body.classList.toggle("studio-mode", mode === "studio");
  document.body.classList.toggle("reader-mode", mode === "reader");
  view.classList.remove("is-entering");
  view.innerHTML = markup;
  requestAnimationFrame(() => view.classList.add("is-entering"));
  window.scrollTo({ top: 0, behavior: "instant" });
}

function navigate(url, replace = false) {
  if (replace) history.replaceState({}, "", url);
  else history.pushState({}, "", url);
  renderRoute();
}

function sectionTitle(title, ornament = "✧", note = "") {
  return `<header class="section-heading"><div><h1>${escapeHTML(title)}</h1><span class="heading-stroke"></span></div><i>${ornament}</i></header>${note ? `<p class="hand-note">${escapeHTML(note)}</p>` : ""}`;
}

function seedFrom(value) {
  let hash = 2166136261;
  for (const char of String(value)) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}

function seededRandom(seed) {
  let value = seed || 1;
  return () => { value += 0x6D2B79F5; let result = value; result = Math.imul(result ^ result >>> 15, result | 1); result ^= result + Math.imul(result ^ result >>> 7, result | 61); return ((result ^ result >>> 14) >>> 0) / 4294967296; };
}

function smoothClosedPath(points, tension = .76) {
  const round = (value) => Math.round(value * 10) / 10;
  let path = `M${round(points[0][0])} ${round(points[0][1])}`;
  for (let index = 0; index < points.length; index += 1) {
    const p0 = points[(index - 1 + points.length) % points.length];
    const p1 = points[index]; const p2 = points[(index + 1) % points.length]; const p3 = points[(index + 2) % points.length];
    const c1 = [p1[0] + (p2[0] - p0[0]) * tension / 6, p1[1] + (p2[1] - p0[1]) * tension / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) * tension / 6, p2[1] - (p3[1] - p1[1]) * tension / 6];
    path += `C${round(c1[0])} ${round(c1[1])} ${round(c2[0])} ${round(c2[1])} ${round(p2[0])} ${round(p2[1])}`;
  }
  return `${path}Z`;
}

function cloudGeometry(post) {
  const random = seededRandom(seedFrom(`${post.id}-${post.slug}`));
  const jitter = (amount) => (random() - .5) * amount;
  const points = [];
  for (let index = 0; index < 7; index += 1) points.push([70 + index * 130 + jitter(18), (index % 2 ? 17 : 40) + jitter(11)]);
  points.push([888 + jitter(10),78 + jitter(12)],[897 + jitter(8),150 + jitter(16)],[887 + jitter(10),224 + jitter(13)]);
  for (let index = 6; index >= 0; index -= 1) points.push([70 + index * 130 + jitter(18), (index % 2 ? 283 : 260) + jitter(11)]);
  points.push([35 + jitter(10),222 + jitter(12)],[27 + jitter(8),150 + jitter(15)],[36 + jitter(10),79 + jitter(12)]);
  const dividerX = 461 + jitter(12);
  const c1x = dividerX - 25 + jitter(14); const c2x = dividerX + 20 + jitter(12); const midx = dividerX - 3 + jitter(10);
  const c3x = dividerX - 26 + jitter(12); const c4x = dividerX + 18 + jitter(12); const endx = dividerX - 5 + jitter(10);
  // The seam deliberately extends beyond the visible cloud so the image mask
  // meets its inset contour without a diagonal closing wedge at either edge.
  const curve = `C${c1x.toFixed(1)} 76 ${c2x.toFixed(1)} 115 ${midx.toFixed(1)} 151 C${c3x.toFixed(1)} 196 ${c4x.toFixed(1)} 255 ${endx.toFixed(1)} 310`;
  return {
    outer: smoothClosedPath(points),
    divider: `M${dividerX.toFixed(1)} -10 ${curve}`,
    paperSide: `M0 -20 H${dividerX.toFixed(1)} V-10 ${curve} L0 320Z`,
  };
}

function cloudCard(post, index) {
  const reverse = index % 2 === 1;
  const geometry = cloudGeometry(post);
  const photoId = `photo-mask-${post.id}-${index}`;
  const outerClipId = `cloud-outer-${post.id}-${index}`;
  const paperPattern = `paper-pattern-${post.id}-${index}`;
  const glowId = `cloud-glow-${post.id}-${index}`;
  const dividerTransform = reverse ? "translate(920 0) scale(-1 1)" : "";
  const imageBox = reverse ? 'x="22" y="10" width="490" height="282"' : 'x="408" y="10" width="490" height="282"';
  const image = post.image_url ? `<g mask="url(#${photoId})"><image href="${escapeHTML(post.image_url)}" ${imageBox} preserveAspectRatio="xMidYMid slice"></image></g><path class="photo-divider" d="${geometry.divider}" transform="${dividerTransform}" clip-path="url(#${outerClipId})"></path>` : "";
  return `<article class="story-cloud ${reverse ? "reverse" : ""}">
    <svg class="cloud-art" viewBox="0 0 920 300" preserveAspectRatio="none" aria-hidden="true"><defs><clipPath id="${outerClipId}"><path d="${geometry.outer}"></path></clipPath><mask id="${photoId}" maskUnits="userSpaceOnUse" x="0" y="0" width="920" height="300"><rect width="920" height="300" fill="black"></rect><path d="${geometry.outer}" transform="translate(12 10) scale(.974 .934)" fill="white"></path><path d="${geometry.paperSide}" transform="${dividerTransform}" fill="black"></path></mask><pattern id="${paperPattern}" width="520" height="520" patternUnits="userSpaceOnUse"><image href="/static/paper.jpg" width="520" height="520" preserveAspectRatio="xMidYMid slice"></image></pattern><linearGradient id="${glowId}" x1="0" y1="0" x2=".72" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"></stop><stop offset=".42" stop-color="#fff8ec" stop-opacity=".12"></stop><stop offset="1" stop-color="#e4ad85" stop-opacity=".08"></stop></linearGradient></defs><path class="cloud-depth" d="${geometry.outer}"></path><path class="paper-foundation" d="${geometry.outer}" fill="url(#${paperPattern})"></path>${image}<path class="cloud-glaze" d="${geometry.outer}" fill="url(#${glowId})"></path><path class="cloud-highlight" d="${geometry.outer}"></path><path class="outer-paper-edge" d="${geometry.outer}"></path></svg>
    ${post.image_url ? `<img class="mobile-card-image" src="${escapeHTML(post.image_url)}" alt="">` : ""}<div class="story-copy">
        <h2>${escapeHTML(post.title)}</h2>
        <p class="story-meta"><span>${escapeHTML(post.category)}</span><b>•</b><time>${escapeHTML(shortDate(post.published_at))}</time><b>•</b><span>by ${escapeHTML(post.author || "Little Bit of Life")}</span></p>
        <p class="story-excerpt">${escapeHTML(post.excerpt)}</p>
        <a class="read-link spa-link" href="/article/${encodeURIComponent(post.slug)}">read more <span>→</span></a>
        <i class="tiny-stars">✦　·　✧</i>
    </div>
    ${index === 0 ? '<img class="heart-sticker" src="/static/heart.png" alt="">' : ""}
    ${index === 2 ? '<img class="card-bow" src="/static/bow.png" alt="">' : ""}
    ${index === 1 ? '<span class="card-tape"></span>' : ""}
  </article>`;
}

function renderHome(posts = state.posts, title = "Latest Articles", note = "") {
  setView(`${sectionTitle(title, "✧", note)}<div class="story-list">${posts.length ? posts.map(cloudCard).join("") : '<div class="empty-paper">No stories drifted this way.</div>'}</div>`);
}

async function renderGallery(version = state.routeVersion) {
  setView('<div class="loading-cloud">arranging the gallery…</div>');
  await Promise.all(state.gallery.map((item) => new Promise((resolve) => { const image = new Image(); image.onload = () => { item.aspect = image.naturalWidth / image.naturalHeight; resolve(); }; image.onerror = resolve; image.src = item.image_url; })));
  if (version !== state.routeVersion) return;
  const rhythm = ["size-medium","size-small","size-large","size-small","size-medium","size-wide","size-small","size-medium"];
  const items = state.gallery.map((item, index) => {
    const aspectClass = item.aspect > 1.18 ? "is-landscape" : item.aspect < .82 ? "is-portrait" : "is-square";
    let sizeClass = rhythm[index % rhythm.length];
    if (aspectClass === "is-landscape" && sizeClass === "size-small") sizeClass = "size-medium";
    if (aspectClass === "is-portrait" && sizeClass === "size-wide") sizeClass = "size-large";
    return `<figure class="gallery-polaroid ${aspectClass} ${sizeClass} tilt-${index % 8}">
    <div class="pin-image"><img src="${escapeHTML(item.image_url)}" alt="${escapeHTML(item.title)}" decoding="async"></div>
    <figcaption><b>${escapeHTML(item.title)}</b><span>${escapeHTML(item.caption)}</span></figcaption>
    <span class="pin-tape"></span>
  </figure>`;
  }).join("");
  setView(`${sectionTitle("Gallery", "♡", "little moments, kept forever")}<div class="gallery-wall">${items || '<div class="empty-paper">The gallery is waiting for a little moment.</div>'}</div>`);
}

function renderEssays() {
  const rows = state.posts.map((post) => `<a class="essay-row spa-link" href="/article/${encodeURIComponent(post.slug)}"><time>${escapeHTML(shortDate(post.published_at))}</time><span><small>${escapeHTML(post.category)}</small><b>${escapeHTML(post.title)}</b><em>${escapeHTML(post.excerpt)}</em></span><i>→</i></a>`).join("");
  setView(`${sectionTitle("Essays", "✧", "longer thoughts for slow afternoons")}<div class="paper-wrap"><span class="sheet-tape"></span><section class="torn-sheet essays-sheet"><p class="sheet-kicker">A home for ideas that needed a little more room to breathe.</p><div class="essay-list">${rows}</div></section></div>`);
}

function renderPlaylists() {
  const cards = state.playlists.map((item, index) => `<article class="mixtape"><span>${String(index + 1).padStart(2, "0")}</span>${item.image_url ? `<div class="playlist-cover"><img src="${escapeHTML(item.image_url)}" alt=""></div>` : '<div class="record"><i></i></div>'}<h2>${escapeHTML(item.title)}</h2><small>${escapeHTML(item.artist || "Little Bit Radio")}</small><p>${escapeHTML(item.mood)}</p>${item.url ? `<a class="play-button" href="${escapeHTML(item.url)}" target="_blank" rel="noopener" aria-label="Listen to ${escapeHTML(item.title)}">▶</a>` : ""}${index === 1 ? '<img class="playlist-heart" src="/static/heart.png" alt="">' : ""}${index === 2 ? '<img class="playlist-stamp" src="/static/botanical-stamp.png" alt="">' : ""}</article>`).join("");
  setView(`${sectionTitle("Playlists", "♫", "soundtracks for the in-between")}<div class="mixtape-grid">${cards || '<div class="empty-paper">No songs are pinned here yet.</div>'}</div>`);
}

function renderSimple(kind) {
  if (kind === "about") {
    const kicker = escapeHTML(state.settings.about_kicker || "Hello, lovely.");
    const paragraphs = String(state.settings.about_body || "A quiet online scrapbook for thoughtful days.").split(/\n\s*\n/).map((text) => `<p>${escapeHTML(text)}</p>`).join("");
    const signature = escapeHTML(state.settings.about_signature || "with love, from this little corner of the internet");
    return setView(`${sectionTitle("About Us", "♡")}<div class="paper-wrap tape-about"><span class="sheet-tape"></span><span class="sheet-tape tape-secondary"></span><section class="about-card about-expanded torn-sheet"><div class="about-portrait"><img class="about-profile" src="/static/about-profile.png" alt="The writer behind Little Bit of Life"><span class="portrait-ring"></span><img class="about-sprig" src="/static/flowers.png" alt=""></div><div class="about-copy"><em>${kicker}</em>${paragraphs}<div class="about-loves"><span>slow stories</span><span>ordinary magic</span><span>photographs worth keeping</span></div><blockquote>${signature} ♡</blockquote><a class="letter-button spa-link" href="/essays">read the journal →</a></div></section></div>`);
  }
  setView(`${sectionTitle("Contact", "♡")}<div class="paper-wrap tape-contact"><span class="sheet-tape"></span><span class="sheet-tape tape-secondary"></span><section class="about-card torn-sheet"><img src="/static/flowers.png" alt=""><div><em>Let’s write to each other.</em><p>For notes, collaborations, or a simple hello, send a letter to hello@little-bit-of-life.com.</p><a class="letter-button" href="mailto:hello@little-bit-of-life.com">write a little letter →</a></div><i class="drawn-heart">♡</i></section></div>`);
}

async function renderArticle(slug, version) {
  setView('<div class="loading-cloud">opening the story…</div>');
  try {
    const data = await api(`/api/posts/${encodeURIComponent(slug)}`);
    if (version !== state.routeVersion) return;
    const post = data.post;
    state.publicCsrf = data.public_csrf || "";
    const articleBody = markdownToHTML(post.body);
    const related = data.related.map((item) => `<a class="related-card spa-link" href="/article/${encodeURIComponent(item.slug)}">${item.image_url ? `<img src="${escapeHTML(item.image_url)}" alt="">` : "<span>☁</span>"}<small>${escapeHTML(item.category)}</small><b>${escapeHTML(item.title)}</b><em>read this story →</em></a>`).join("");
    const hero = post.image_url ? `<img src="${escapeHTML(post.image_url)}" alt="${escapeHTML(post.title)}">` : "<span>☁</span>";
    const extras = (post.extra_images || []).map((item,index) => `<figure class="article-extra extra-${index % 3}"><span class="pink-tape"></span><img src="${escapeHTML(item.image_url)}" alt="${escapeHTML(item.caption || "Article photograph")}">${item.caption ? `<figcaption>${escapeHTML(item.caption)}</figcaption>` : ""}</figure>`).join("");
    const comments = (data.comments || []).map((comment,index) => `<article class="reader-comment note-${index % 4}"><span class="comment-pin-tape"></span><header><b>${escapeHTML(comment.username)}</b><time datetime="${escapeHTML(comment.created_at)}">${escapeHTML(commentDateTime(comment.created_at))}</time></header><p>${escapeHTML(comment.body)}</p></article>`).join("");
    setView(`<article class="reader-paper">
      <header class="reader-bar"><a class="spa-link" href="/">← back to all articles</a><span>${escapeHTML(post.category)}　•　${escapeHTML(longDate(post.published_at)).toUpperCase()}　•　BY ${escapeHTML(post.author || "Little Bit of Life").toUpperCase()}</span><b>LITTLE BIT DAILY</b></header>
      <section class="reader-copy"><header><h1>${escapeHTML(post.title)}</h1><em>${escapeHTML(post.subtitle)}</em></header><figure class="reader-hero"><span class="hero-tape tape-nw"></span><span class="hero-tape tape-ne"></span><span class="hero-tape tape-sw"></span><span class="hero-tape tape-se"></span><div class="hero-photo">${hero}</div><figcaption>There is poetry in ordinary days.</figcaption></figure><div class="prose markdown-body">${articleBody}</div>${extras ? `<div class="article-photo-grid">${extras}</div>` : ""}</section>
      <section class="reader-community"><header><span>leave a little trace</span><h2>Hearts & handwritten notes</h2><p>A tiny guestbook for kind thoughts. Please keep this corner gentle.</p></header><div class="like-row"><button type="button" data-action="like-post" data-slug="${escapeHTML(post.slug)}" class="like-button ${data.liked ? "is-liked" : ""}"><span>${data.liked ? "♥" : "♡"}</span><b>${data.liked ? "remove my heart" : "leave a heart"}</b><em>${Number(data.like_count) || 0}</em></button></div><form id="comment-form" data-slug="${escapeHTML(post.slug)}" class="comment-form"><label>Your pen name<input name="username" minlength="2" maxlength="30" required value="${escapeHTML(state.commenterName)}" placeholder="Misty Reader"></label><label>Your little note<textarea name="body" minlength="2" maxlength="1000" rows="5" required placeholder="This made me think of..."></textarea></label><button class="pink-button" type="submit">pin my note →</button><small>Five notes per hour, because even guestbooks need breathing room.</small></form><div class="comment-list">${comments || '<p class="soft-empty">No notes yet. You could leave the first little hello.</p>'}</div></section>
      <footer class="reader-related"><span>keep wandering</span><h2>You might also enjoy</h2><div>${related}</div></footer>
      <img class="reader-flower" src="/static/flowers.png" alt="">
      <img class="reader-paperclip" src="/static/paperclip.png" alt="">
    </article>`, "reader");
  } catch (error) {
    setView(`<section class="empty-paper"><h1>That cloud drifted away.</h1><p>${escapeHTML(error.message)}</p><a class="spa-link" href="/">return home</a></section>`);
  }
}

function studioLogin(error = "") {
  setView(`${sectionTitle("Private Studio", "✦", "your quiet corner behind the clouds")}<div class="paper-wrap studio-login-wrap"><span class="sheet-tape"></span><section class="studio-login torn-sheet"><img src="/static/bow.png" alt=""><p class="studio-eyebrow">welcome back, lovely</p><h2>Tend your little corner</h2><p>Write stories, arrange photographs, and keep every small thing in its place.</p>${error ? `<div class="form-message">${escapeHTML(error)}</div>` : ""}<form id="login-form"><label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label><button type="button" data-action="login" class="pink-button">enter the studio →</button></form></section></div>`, "studio");
}

function studioDashboard() {
  const posts = state.studioPosts.map((post) => `<article class="studio-story-row"><span class="status-dot ${post.is_published ? "live" : "draft"}"></span><div><small>${escapeHTML(post.category)} · ${escapeHTML(shortDate(post.published_at))} · by ${escapeHTML(post.author || "Little Bit of Life")}</small><h3>${escapeHTML(post.title)}</h3><p>${escapeHTML(post.excerpt)}</p></div><span class="story-status">${post.is_published ? "published" : "draft"}</span><div class="studio-actions"><button data-action="edit-post" data-id="${post.id}">edit</button><button data-action="delete-post" data-id="${post.id}">delete</button></div></article>`).join("");
  const gallery = state.studioGallery.map((item) => `<figure class="studio-gallery-card"><img src="${escapeHTML(item.image_url)}" alt=""><figcaption><b>${escapeHTML(item.title)}</b><span>${escapeHTML(item.caption)}</span></figcaption><button data-action="delete-gallery" data-id="${item.id}" aria-label="Delete ${escapeHTML(item.title)}">×</button></figure>`).join("");
  const playlists = state.studioPlaylists.map((item) => `<article class="studio-playlist-row">${item.image_url ? `<img src="${escapeHTML(item.image_url)}" alt="">` : '<span class="studio-record">♫</span>'}<div><b>${escapeHTML(item.title)}</b><small>${escapeHTML(item.artist || "No artist")} · ${escapeHTML(item.mood || "no mood note")}</small></div><div class="studio-actions"><button data-action="edit-playlist" data-id="${item.id}">edit</button><button data-action="delete-playlist" data-id="${item.id}">delete</button></div></article>`).join("");
  const comments = state.studioComments.map((item) => `<article class="moderation-row"><div><small>${escapeHTML(item.post_title)} · ${escapeHTML(longDate(item.created_at))}</small><h3>${escapeHTML(item.username)} ${item.is_blocked ? '<em>blocked</em>' : ""}</h3><p>${escapeHTML(item.body)}</p><code>visitor ${escapeHTML(item.identity_hash.slice(0, 10))}</code></div><div class="studio-actions"><button data-action="delete-comment" data-id="${item.id}">delete note</button>${item.is_blocked ? `<button data-action="unblock-user" data-identity="${item.identity_hash}">unblock</button>` : `<button data-action="block-user" data-identity="${item.identity_hash}">block visitor</button>`}</div></article>`).join("");
  const blocks = state.studioBlocks.map((item) => `<span class="blocked-chip">visitor ${escapeHTML(item.identity_hash.slice(0,10))}<button data-action="unblock-user" data-identity="${item.identity_hash}" aria-label="Unblock visitor">×</button></span>`).join("");
  const setting = (key) => escapeHTML(state.settings[key] || "");
  setView(`<section class="studio-dashboard">
    <header class="studio-title"><div><span>your quiet corner</span><h1>Studio</h1><p>Everything you need, without leaving the page.</p></div><div><button class="studio-secondary" data-action="logout">log out</button><button class="pink-button" data-action="new-post">+ new story</button></div></header>
    <div class="studio-summary"><article><b>${state.studioPosts.length}</b><span>stories</span></article><article><b>${state.studioGallery.length}</b><span>gallery moments</span></article><article><b>${state.studioPlaylists.length}</b><span>songs & playlists</span></article><article><b>${state.studioComments.length}</b><span>reader notes</span></article></div>
    <section class="studio-panel"><header><div><span>01</span><h2>Stories</h2></div><p>draft, polish, publish</p></header><div class="studio-story-list">${posts || '<p class="soft-empty">No stories yet.</p>'}</div></section>
    <section class="studio-panel gallery-panel"><header><div><span>02</span><h2>Gallery</h2></div><p>your visual scrapbook</p></header>
      <form id="gallery-form" class="studio-upload"><label>Title<input name="title" maxlength="100" required placeholder="Sunday light"></label><label>Caption<input name="caption" maxlength="180" placeholder="a tiny memory..."></label><label class="file-field">Image<input type="file" name="image" accept="image/jpeg,image/png,image/webp" required><span>choose an image</span></label><button type="button" data-action="save-gallery" class="pink-button">add moment →</button></form>
      <div class="studio-gallery-grid">${gallery || '<p class="soft-empty">No gallery moments yet.</p>'}</div>
    </section>
    <section class="studio-panel"><header><div><span>03</span><h2>Music shelf</h2></div><p>songs, mixes & little soundtracks</p></header>
      <form id="playlist-form" class="studio-playlist-form"><input type="hidden" name="id"><label>Song or playlist title<input name="title" maxlength="120" required placeholder="cloudy-window mornings"></label><label>Artist / curator<input name="artist" maxlength="120" placeholder="Little Bit Radio"></label><label>Listening link<input type="url" name="url" maxlength="500" placeholder="https://open.spotify.com/..."></label><label>Mood note<input name="mood" maxlength="180" placeholder="soft piano · rainy windows"></label><label class="file-field">Cover art<input type="file" name="image" accept="image/jpeg,image/png,image/webp"><span>choose cover (optional)</span></label><button type="button" data-action="save-playlist" class="pink-button">pin to shelf →</button></form>
      <div class="studio-playlist-list">${playlists || '<p class="soft-empty">No music pinned yet.</p>'}</div>
    </section>
    <section class="studio-panel settings-panel"><header><div><span>04</span><h2>Little details</h2></div><p>small words, thoughtfully placed</p></header>
      <form id="settings-form" class="studio-settings-form"><fieldset><legend>Little note</legend><p>The taped reminder tucked into the sidebar.</p><label>Note heading<input name="reminder_title" maxlength="80" required value="${setting("reminder_title")}"></label><label>Note message<textarea name="reminder_body" rows="4" maxlength="240" required>${setting("reminder_body")}</textarea></label></fieldset><fieldset><legend>About page</legend><p>A few personal words for the people who wander in.</p><label>Opening line<input name="about_kicker" maxlength="100" required value="${setting("about_kicker")}"></label><label>About text<textarea name="about_body" rows="6" maxlength="900" required>${setting("about_body")}</textarea></label><label>Sign-off<input name="about_signature" maxlength="140" required value="${setting("about_signature")}"></label></fieldset><fieldset class="search-detail"><legend>Search</legend><p>The quiet invitation inside the search field.</p><label>Placeholder<input name="search_placeholder" maxlength="80" required value="${setting("search_placeholder")}"></label></fieldset><button type="button" data-action="save-settings" class="pink-button">save little details →</button></form>
      <img src="/static/floral-cluster-v2.png" alt="" aria-hidden="true">
    </section>
    <section class="studio-panel moderation-panel"><header><div><span>05</span><h2>Guestbook garden</h2></div><p>moderate notes & visitors</p></header><div class="blocked-list">${blocks || '<small>No visitors are blocked.</small>'}</div><div class="moderation-list">${comments || '<p class="soft-empty">No reader notes have arrived yet.</p>'}</div></section>
  </section>`, "studio");
}

function editPlaylist(id) {
  const item = state.studioPlaylists.find((entry) => entry.id === Number(id));
  const form = document.querySelector("#playlist-form");
  if (!item || !form) return;
  ["id", "title", "artist", "url", "mood"].forEach((key) => { form.elements[key].value = item[key] || ""; });
  form.querySelector("[data-action='save-playlist']").textContent = "update shelf →";
  form.scrollIntoView({ behavior: "smooth", block: "center" });
  form.elements.title.focus({ preventScroll: true });
}

function studioEditor(id = null) {
  const post = id ? state.studioPosts.find((item) => item.id === Number(id)) : null;
  const value = (key, fallback = "") => escapeHTML(post ? post[key] : fallback);
  const existingPhotos = (post?.extra_images || []).map((item) => `<figure class="existing-article-photo"><img src="${escapeHTML(item.image_url)}" alt=""><figcaption>${escapeHTML(item.caption || "Article photograph")}</figcaption><button type="button" data-action="delete-article-image" data-id="${item.id}" data-post="${post.id}">remove</button></figure>`).join("");
  setView(`<div class="paper-wrap editor-wrap"><span class="sheet-tape"></span><section class="editor-sheet torn-sheet"><header><button class="back-button" data-action="studio-home">← studio</button><div><span>${post ? "polish this piece" : "begin something soft"}</span><h1>${post ? "Edit story" : "New story"}</h1></div><i>✧</i></header>
    <form id="post-form"><input type="hidden" name="id" value="${post ? post.id : ""}">
      <label>Title<input name="title" maxlength="120" required value="${value("title")}" placeholder="A beautiful little thought"><small>The story address is made automatically from this title.</small></label>
      <label>Little subtitle<input name="subtitle" maxlength="180" value="${value("subtitle")}" placeholder="Collect moments, not things."></label>
      <div class="form-pair"><label>Category<input name="category" maxlength="50" value="${value("category", "journal")}"></label><label>Author name<input name="author" maxlength="100" required value="${value("author", state.settings.brand_name || "Little Bit of Life")}"></label></div>
      <label>Publish date<input type="date" name="published_at" required value="${value("published_at", new Date().toISOString().slice(0, 10))}"></label>
      <label>Card excerpt<textarea name="excerpt" rows="3" maxlength="320" required>${value("excerpt")}</textarea></label>
      <label>Article body <small>Markdown supported: headings, **bold**, *italic*, links, quotes, lists, and code.</small><textarea name="body" rows="15" required placeholder="# A little heading\n\nWrite with **emphasis**, *softly*.\n\n- a small list\n- another thought">${value("body")}</textarea></label>
      <section class="article-images-editor"><header><div><b>Article photographs</b><small>Add up to four images at a time. Portrait and landscape both work.</small></div><span>optional collage</span></header>${existingPhotos ? `<div class="existing-article-photos">${existingPhotos}</div>` : ""}<div class="extra-image-inputs">${[1,2,3,4].map((number) => `<div><label class="file-field">Photo ${number}<input type="file" name="extra_image_${number}" accept="image/jpeg,image/png,image/webp"><span>choose photograph</span></label><label>Caption<input name="extra_caption_${number}" maxlength="180" placeholder="a quiet afternoon..."></label></div>`).join("")}</div></section>
      <div class="editor-bottom"><label class="file-field">Cover image<input type="file" name="image" accept="image/jpeg,image/png,image/webp"><span>${post?.has_image ? "replace current cover" : "choose a cover"}</span></label>${post?.image_url ? `<img src="${escapeHTML(post.image_url)}" alt="Current cover">` : ""}<label class="publish-check"><input type="checkbox" name="is_published" value="1" ${!post || post.is_published ? "checked" : ""}><span>Publish this story</span></label><button type="button" data-action="save-post" class="pink-button">save story →</button></div>
    </form></section></div>`, "studio");
}

async function refreshStudio() {
  const data = await api("/api/studio/bootstrap");
  state.authenticated = data.authenticated;
  state.csrf = data.csrf || "";
  state.studioPosts = data.posts || [];
  state.studioGallery = data.gallery || [];
  state.studioPlaylists = data.playlists || [];
  state.studioComments = data.comments || [];
  state.studioBlocks = data.blocks || [];
  state.playlists = data.playlists || state.playlists;
  state.settings = data.settings || state.settings;
  applySiteSettings();
  return data;
}

async function renderStudio(path) {
  try {
    await refreshStudio();
    if (!state.authenticated) return studioLogin();
    const edit = path.match(/^\/studio\/edit\/(\d+)/);
    if (path === "/studio/new") return studioEditor();
    if (edit) return studioEditor(edit[1]);
    studioDashboard();
  } catch (error) {
    studioLogin(error.message);
  }
}

async function renderRoute() {
  const version = ++state.routeVersion;
  const path = location.pathname.replace(/\/$/, "") || "/";
  const nav = path === "/" ? "home" : path.split("/")[1];
  document.querySelectorAll("[data-nav]").forEach((link) => link.classList.toggle("active", link.dataset.nav === nav));
  if (path.startsWith("/studio")) return renderStudio(path);
  document.body.classList.remove("studio-mode");
  if (path === "/") return renderHome();
  if (path === "/gallery") return renderGallery(version);
  if (path === "/essays") return renderEssays();
  if (path === "/playlists") return renderPlaylists();
  if (path === "/about" || path === "/contact") return renderSimple(path.slice(1));
  if (path.startsWith("/article/")) return renderArticle(decodeURIComponent(path.slice(9)), version);
  if (path === "/search") {
    const query = new URLSearchParams(location.search).get("q")?.trim() || "";
    const lower = query.toLowerCase();
    const results = state.posts.filter((post) => [post.title, post.excerpt, post.body, post.category].some((value) => value.toLowerCase().includes(lower)));
    return renderHome(results, "Search", `${results.length} little result${results.length === 1 ? "" : "s"} for “${query}”`);
  }
  setView('<section class="empty-paper"><h1>404</h1><p>This page floated away.</p><a class="spa-link" href="/">return home</a></section>');
}

function runSearch(form) {
  const query = new FormData(form).get("q")?.toString().trim();
  if (query) navigate(`/search?q=${encodeURIComponent(query)}`);
}

async function runLogin(form) {
  try {
    await api("/api/studio/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: new FormData(form).get("password") }) });
    toast("Welcome back to your studio ♡"); await refreshStudio(); studioDashboard();
  } catch (error) { studioLogin(error.message); }
}

async function saveStudioForm(form) {
  const missing = [...form.querySelectorAll("[required]")].find((field) => !field.value);
  if (missing) {
    missing.focus();
    toast("Please finish the highlighted field first.", "error");
    return;
  }
  const button = form.querySelector("button[data-action^='save-']");
  const original = button.textContent; button.disabled = true; button.textContent = "saving…";
  try {
    const formName = form.getAttribute("id");
    const endpoints = { "post-form": "/api/studio/posts", "gallery-form": "/api/studio/gallery", "playlist-form": "/api/studio/playlists", "settings-form": "/api/studio/settings" };
    const endpoint = endpoints[formName];
    if (!endpoint) throw new Error("This studio form is not connected.");
    await api(endpoint, { method: "POST", headers: { "X-CSRF-Token": state.csrf }, body: new FormData(form) });
    const messages = { "post-form": "Story saved beautifully.", "gallery-form": "Moment added to the gallery.", "playlist-form": "Music pinned to your shelf.", "settings-form": "Your little details are saved." };
    toast(messages[formName]);
    await refreshStudio(); navigate("/studio", true);
  } catch (error) {
    toast(error.message, "error"); button.disabled = false; button.textContent = original;
  }
}

async function leaveHeart(button) {
  button.disabled = true;
  try {
    const data = await api(`/api/posts/${encodeURIComponent(button.dataset.slug)}/like`, { method: "POST", headers: { "Content-Type": "application/json", "X-Public-CSRF": state.publicCsrf }, body: "{}" });
    button.classList.toggle("is-liked", data.liked);
    button.querySelector("span").textContent = data.liked ? "♥" : "♡";
    button.querySelector("b").textContent = data.liked ? "remove my heart" : "leave a heart";
    button.querySelector("em").textContent = data.like_count;
    toast(data.liked ? "Your heart landed safely ♡" : "Your heart floated home again.");
    button.disabled = false;
  } catch (error) { button.disabled = false; toast(error.message, "error"); }
}

async function submitComment(form) {
  const button=form.querySelector("button");
  const fields=new FormData(form);
  const username=String(fields.get("username") || "").trim();
  const body=String(fields.get("body") || "").trim();
  if (!username || !body) return toast("Give your note a name and a few words first.","error");
  button.disabled=true; button.textContent="pinning…";
  try {
    await api(`/api/posts/${encodeURIComponent(form.dataset.slug)}/comments`, { method:"POST", headers:{ "Content-Type":"application/json", "X-Public-CSRF":state.publicCsrf }, body:JSON.stringify({username,body}) });
    state.commenterName=username;
    toast("Your note is pinned in the guestbook ♡");
    await renderArticle(form.dataset.slug,state.routeVersion);
  } catch (error) { button.disabled=false; button.textContent="pin my note →"; toast(error.message,"error"); }
}

document.addEventListener("click", async (event) => {
  const secretBrand = event.target.closest(".brand");
  if (secretBrand) {
    const now = Date.now();
    const previousAt = Number(sessionStorage.getItem("littlebit_brand_tap_at") || 0);
    const previousCount = Number(sessionStorage.getItem("littlebit_brand_taps") || 0);
    const tapCount = now - previousAt < 1000 ? previousCount + 1 : 1;
    sessionStorage.setItem("littlebit_brand_tap_at", String(now));
    sessionStorage.setItem("littlebit_brand_taps", String(tapCount));
    if (tapCount >= 3) {
      sessionStorage.removeItem("littlebit_brand_taps");
      sessionStorage.removeItem("littlebit_brand_tap_at");
      event.preventDefault();
      toast("A little door opened behind the clouds ✦");
      navigate("/studio");
      return;
    }
  }
  const link = event.target.closest("a.spa-link");
  if (link && !event.metaKey && !event.ctrlKey && link.origin === location.origin) {
    event.preventDefault(); navigate(link.pathname + link.search); return;
  }
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "search") return runSearch(document.querySelector("#search-form"));
  if (action === "open-studio") return navigate("/studio");
  if (action === "like-post") return leaveHeart(button);
  if (action === "login") return runLogin(button.closest("form"));
  if (["save-post", "save-gallery", "save-playlist", "save-settings"].includes(action)) return saveStudioForm(button.closest("form"));
  if (action === "new-post") return navigate("/studio/new");
  if (action === "edit-post") return navigate(`/studio/edit/${button.dataset.id}`);
  if (action === "edit-playlist") return editPlaylist(button.dataset.id);
  if (action === "delete-article-image") {
    if (!window.confirm("Remove this photograph from the article?")) return;
    try {
      await api(`/api/studio/article-images/${button.dataset.id}`, { method: "DELETE", headers: { "X-CSRF-Token": state.csrf } });
      toast("Photograph removed."); await refreshStudio(); studioEditor(button.dataset.post);
    } catch (error) { toast(error.message, "error"); }
    return;
  }
  if (action === "studio-home") return navigate("/studio");
  if (action === "play") return toast("This playlist is waiting for your Spotify link ♫");
  if (action === "logout") {
    await api("/api/studio/logout", { method: "POST", headers: { "X-CSRF-Token": state.csrf } });
    state.authenticated = false; toast("Studio tucked away safely."); navigate("/studio", true); return;
  }
  if (action === "delete-comment") {
    if (!window.confirm("Remove this reader note?")) return;
    try { await api(`/api/studio/comments/${button.dataset.id}`, {method:"DELETE",headers:{"X-CSRF-Token":state.csrf}}); toast("Reader note removed."); await refreshStudio(); studioDashboard(); }
    catch (error) { toast(error.message,"error"); }
    return;
  }
  if (action === "block-user") {
    if (!window.confirm("Block this visitor from leaving future notes and hearts?")) return;
    try { await api("/api/studio/blocks", {method:"POST",headers:{"Content-Type":"application/json","X-CSRF-Token":state.csrf},body:JSON.stringify({identity_hash:button.dataset.identity})}); toast("Visitor blocked from the guestbook."); await refreshStudio(); studioDashboard(); }
    catch (error) { toast(error.message,"error"); }
    return;
  }
  if (action === "unblock-user") {
    try { await api(`/api/studio/blocks/${button.dataset.identity}`, {method:"DELETE",headers:{"X-CSRF-Token":state.csrf}}); toast("Visitor can write again."); await refreshStudio(); studioDashboard(); }
    catch (error) { toast(error.message,"error"); }
    return;
  }
  if (["delete-post", "delete-gallery", "delete-playlist"].includes(action)) {
    const labels = { "delete-post": "story", "delete-gallery": "gallery image", "delete-playlist": "song or playlist" };
    if (!window.confirm(`Delete this ${labels[action]}? This cannot be undone.`)) return;
    const types = { "delete-post": "posts", "delete-gallery": "gallery", "delete-playlist": "playlists" };
    const type = types[action];
    try {
      await api(`/api/studio/${type}/${button.dataset.id}`, { method: "DELETE", headers: { "X-CSRF-Token": state.csrf } });
      toast("Deleted."); await refreshStudio(); studioDashboard();
    } catch (error) { toast(error.message, "error"); }
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  const formName = form.getAttribute("id");
  if (formName === "search-form") {
    event.preventDefault(); return runSearch(form);
  }
  if (formName === "login-form") {
    event.preventDefault(); return runLogin(form);
  }
  if (formName === "comment-form") {
    event.preventDefault(); return submitComment(form);
  }
  if (["post-form", "gallery-form", "playlist-form", "settings-form"].includes(formName)) {
    event.preventDefault(); return saveStudioForm(form);
  }
});

window.addEventListener("popstate", renderRoute);

function initAmbientMotion() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const root = document.documentElement;
  let targetX = 0, targetY = 0, currentX = 0, currentY = 0;
  const updateScroll = () => { targetY = Math.max(-34, Math.min(10, window.scrollY * -.06)); };
  const updatePointer = (event) => { targetX = ((event.clientX / window.innerWidth) - .5) * -12; };
  window.addEventListener("scroll", updateScroll, { passive:true });
  window.addEventListener("pointermove", updatePointer, { passive:true });
  const tick = () => {
    currentX += (targetX - currentX) * .035;
    currentY += (targetY - currentY) * .045;
    root.style.setProperty("--sky-x", `${currentX.toFixed(2)}px`);
    root.style.setProperty("--sky-y", `${currentY.toFixed(2)}px`);
    const moving = document.querySelectorAll(".story-cloud,.gallery-polaroid,.mixtape,.paper-wrap,.reader-hero,.related-card");
    moving.forEach((element, index) => {
      const rect = element.getBoundingClientRect();
      const normalized = (rect.top + rect.height * .5 - window.innerHeight * .5) / window.innerHeight;
      const depth = 8 + (index % 3) * 3;
      const y = Math.max(-13, Math.min(13, normalized * -depth));
      const x = currentX * (.08 + (index % 3) * .025);
      element.style.setProperty("--parallax-y", `${y.toFixed(2)}px`);
      element.style.setProperty("--parallax-x", `${x.toFixed(2)}px`);
    });
    requestAnimationFrame(tick);
  };
  updateScroll(); requestAnimationFrame(tick);
}

async function start() {
  try {
    const [posts, gallery, site] = await Promise.all([api("/api/posts"), api("/api/gallery"), api("/api/site")]);
    state.posts = posts.posts;
    state.gallery = gallery.gallery;
    state.playlists = site.playlists || [];
    state.settings = site.settings || state.settings;
    applySiteSettings();
    renderRoute();
  } catch (error) {
    setView(`<section class="empty-paper"><h1>Couldn’t open the clouds.</h1><p>${escapeHTML(error.message)}</p></section>`);
  }
}

initAmbientMotion();
start();
