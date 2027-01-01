// Run with Node 24 after installing the project's existing dependencies.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { marketplaceCatalog } from '../src/lib/packs/seed.ts';
const origin = 'https://pebble-agents.vercel.app';
const repo = 'https://github.com/pebble-agents/pebble-agents';
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
assert.equal(escape('<a "x">&'), '&lt;a &quot;x&quot;&gt;&amp;');
const packs = marketplaceCatalog().map(x => x.gap).filter(x => !['market-research-desk', 'finance-desk'].includes(x.slug));
assert.equal(new Set(packs.map(p => p.slug)).size, packs.length);
const mark = '<img src="/mark.svg" width="34" height="34" alt="">';
const page = (title, description, path, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)} | Pebble Agents</title><meta name="description" content="${escape(description)}">
<link rel="canonical" href="${origin}${path}"><meta property="og:url" content="${origin}${path}"><meta property="og:type" content="website"><meta property="og:title" content="${escape(title)} | Pebble Agents"><meta property="og:description" content="${escape(description)}"><meta property="og:image" content="${origin}/images/og.jpg"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#ece7de"><link rel="icon" href="/pebble-icon.png" sizes="256x256"><link rel="icon" href="/mark.svg" type="image/svg+xml"><link rel="stylesheet" href="/site.css"><script src="/site.js" defer></script><script src="/live/cast.js" type="module"></script></head>
<body class="plain"><a class="skip" href="#main">Skip to the page</a>
<header class="nav"><a class="brand" href="/">${mark}Pebble Agents</a><nav aria-label="Main"><a href="/#day">A day with them</a><a href="/packs/">Teams</a><a href="/#yours">Your data</a><a href="/#questions">Questions</a></nav><a class="btn small" href="${repo}/releases/latest" data-download><span>Download</span></a></header>
<main class="pack" id="main"><h1>${escape(title)}</h1><p class="lead">${escape(description)}</p>${body}</main>
<footer><p>Pebble Agents. Made in the open, MIT license.</p><nav aria-label="Footer"><a href="/packs/">All teams</a><a href="${repo}/releases">Releases</a><a href="${repo}">Source</a><a href="${repo}/issues">Report a problem</a></nav></footer></body></html>\n`;
/** Somebody from the app, drawn live by docs/live/cast.js. */
const living = name => `<canvas data-agent="${escape(name)}" aria-hidden="true"></canvas>`;
/** Roles read "Writer: drafts articles…": the job, then what it is. */
const job = role => escape(role.split(':')[0]);
const does = role => escape(role.split(':').slice(1).join(':').trim().replace(/^./, c => c.toUpperCase()));
const paths = ['/','/packs/'];
await mkdir(new URL('../docs/packs/', import.meta.url), {recursive:true});
for (const pack of packs) {
  assert.match(pack.slug, /^[a-z0-9-]+$/);
  const path = `/packs/${pack.slug}/`;
  paths.push(path);
  const body = `<ul class="lineup" style="--n:${pack.agents.length}">${pack.agents.map(a => `<li>${living(a.name)}<b>${escape(a.name)}</b><span>${job(a.role)}</span></li>`).join('')}</ul>
<h2>Who does what</h2><div class="people">${pack.agents.map(a => `<div><h3>${escape(a.name)}</h3><p>${does(a.role) || job(a.role)}</p><ul>${a.skills.filter(s=>s.enabled).map(s=>`<li>${escape(s.name)}</li>`).join('')}</ul></div>`).join('')}</div>
${pack.knowledge?.length ? `<h2>What they already know</h2><ul class="docs">${pack.knowledge.map(d=>`<li>${escape(d.title)}</li>`).join('')}</ul><p>Add your own documents and they’ll read those before answering too.</p>` : ''}
<h2>Start with ${escape(pack.name)}</h2><ol class="how"><li><a href="${repo}/releases/latest">Download Pebble Agents for Mac</a> and connect Claude or ChatGPT.</li><li>Open Explore, find <strong>${escape(pack.name)}</strong> and choose Start chatting.</li><li>Say what you need.${pack.agents.length > 1 ? ' Tick “Ask the team” to let them hand work to each other.' : ''}</li></ol>
<p>Everything about them can be changed: instructions, skills, knowledge and memory. Your chats and files stay on your Mac. Your messages, and what’s needed to answer them, go to the AI provider you connect. Check their work before you rely on it.</p>`;
  await mkdir(new URL(`../docs${path}`, import.meta.url), {recursive:true});
  await writeFile(new URL(`../docs${path}index.html`, import.meta.url), page(pack.name,pack.description,path,body));
}
await writeFile(new URL('../docs/packs/index.html', import.meta.url),page('Find your team','Ready-made teams for writing, coding, research, studying or your next job. Start with one and make it yours.','/packs/',`<div class="all">${packs.map(p=>`<a href="/packs/${p.slug}/"><div class="row">${p.agents.map(a=>living(a.name)).join('')}</div><h2>${escape(p.name)}</h2><p>${escape(p.description)}</p></a>`).join('')}</div>`));
await writeFile(new URL('../docs/sitemap.xml',import.meta.url),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(p=>`<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>\n`);
await writeFile(new URL('../docs/robots.txt',import.meta.url),`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
for (const path of paths) {
 const html = await readFile(new URL(`../docs${path}index.html`,import.meta.url),'utf8');
 assert.ok(html.includes(`rel="canonical" href="${origin}${path}"`),path);
 assert.ok(html.includes('<h1>'),path);
}
console.log(`Verified ${paths.length} discoverable pages.`);
