// Builds the public calculator pages (public/tools/**) and public/sitemap.xml from seo/pages.mjs, public/calc.js and public/tax.js.
//   node seo/build.mjs          write the pages
//   node seo/build.mjs --check  write nothing; exit 1 if a committed page differs from what would be written (test.js runs this)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SITE, UPDATED, TOOLS, HUB } from './pages.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PUB = path.join(ROOT, 'public');
const T = require(path.join(PUB, 'tax.js')), K = require(path.join(PUB, 'calc.js'));
const check = process.argv.includes('--check');
const lf = (s) => s.replace(/\r\n/g, '\n');
const esc = K.esc;
const P2 = (n) => '₱' + K.peso(n), P = (n) => P2(n).replace(/\.00$/, '');
// The address of a script or stylesheet carries a mark of its content, so a browser never keeps an old copy after a change.
const ver = (file) => `/${file}?v=${crypto.createHash('sha256').update(lf(fs.readFileSync(path.join(PUB, file), 'utf8'))).digest('hex').slice(0, 8)}`;
const url = (slug) => `${SITE}/tools/${slug ? slug + '/' : ''}`;
const bySlug = (s) => { const t = TOOLS.find((x) => x.slug === s); if (!t) throw new Error('No such tool page: ' + s); return t; };
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const ld = (graph) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;
const crumbsLd = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) });

const head = ({ title, desc, canonical, graph }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | KwentaKo</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<meta name="theme-color" content="#064a38">
<meta property="og:type" content="website">
<meta property="og:site_name" content="KwentaKo">
<meta property="og:locale" content="en_PH">
<meta property="og:url" content="${canonical}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
${ld(graph)}
<link rel="icon" type="image/svg+xml" href="/logo.svg">
<link rel="stylesheet" href="${ver('styles.css')}">
<link rel="stylesheet" href="${ver('pages.css')}">
</head>
<body class="pub">
<header class="l-top"><a class="brand" href="/"><img src="/logo.svg" alt=""><span>Kwenta<b>Ko</b></span></a><nav><a href="/tools/">Free calculators</a><a href="/#features">Features</a><a href="/#pricing">Pricing</a><a class="btn small" href="/">Start free</a></nav></header>
<main>
`;
const cta = `<section class="cta">
<div><h2>Stop retyping these figures for every client.</h2>
<p>KwentaKo is accounting software for Filipino accountants and bookkeepers. Record each client's sales and purchases once, and the VAT, percentage tax, withholding and income tax worksheets are computed from the books, with financial statements and a deadline tracker. Free for up to 3 clients.</p></div>
<a class="btn big" href="/">Start free</a>
</section>
`;
const foot = `</main>
<footer class="l-foot"><a class="brand" href="/" style="font-size:15px"><img src="/logo.svg" alt="" style="width:22px;height:22px;border-radius:6px"><span>Kwenta<b>Ko</b></span></a><span>Computed from rates published by the BIR, SSS, PhilHealth and Pag-IBIG. A calculator is not tax advice: always review figures against the latest issuances before filing.</span><span><a href="/tools/">Free calculators</a> · <a href="/terms.html">Terms</a> · <a href="/privacy.html">Privacy</a></span></footer>
`;
const card = (t) => `<a class="tool-card" href="/tools/${t.slug}/"><b>${esc(t.name)}</b><span>${esc(t.card)}</span></a>`;

function toolPage(t) {
  const canonical = url(t.slug), x = { T, P, P2, v: K.complete(t.calc, T, t.values) };
  const faq = t.faq(x);
  const graph = [
    { '@type': 'WebApplication', '@id': canonical + '#calculator', name: t.h1.charAt(0).toUpperCase() + t.h1.slice(1), url: canonical, description: t.desc, applicationCategory: 'FinanceApplication', operatingSystem: 'Web browser',
      inLanguage: 'en-PH', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'PHP' }, isPartOf: { '@id': SITE + '/#site' }, publisher: { '@id': SITE + '/#org' }, dateModified: UPDATED },
    crumbsLd([['KwentaKo', SITE + '/'], ['Free calculators', url('')], [t.name, canonical]]),
    { '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: text(a) } })) },
  ];
  return head({ title: t.title, desc: t.desc, canonical, graph }) + `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">KwentaKo</a> › <a href="/tools/">Free calculators</a> › <span>${esc(t.name)}</span></nav>
<h1>${esc(t.h1)}</h1>
<p class="lead">${esc(t.lead)}</p>
<section class="calc-body" aria-label="Calculator">
<form class="card" data-calc="${t.calc}"><div class="grid">${K.fieldsHtml(t.calc, T, t.values)}</div>
<div class="actions noprint"><button type="button" class="btn ghost small" data-clear>Clear the amounts</button></div></form>
<div class="card result-card"><h2>Result</h2><table class="result"><tbody id="calc-result" aria-live="polite">${K.rowsHtml(t.calc, T, t.values)}</tbody></table>
<div class="actions noprint"><button type="button" class="btn ghost small" data-copy>Copy link</button><a class="btn ghost small" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(canonical)}" target="_blank" rel="noopener">Share on Facebook</a><button type="button" class="btn ghost small" data-print>Print</button></div></div>
</section>
<p class="muted fine">The amounts shown at first are an example. Type your own figures and the result updates as you type. Nothing you enter leaves your browser.</p>
<article class="prose">
${t.how(x)}
<h2>Common questions</h2>
${faq.map(([q, a]) => `<details class="faq"><summary>${esc(q)}</summary><div class="faq-a">${a}</div></details>`).join('\n')}
</article>
${cta}<section class="more"><h2>Related calculators</h2><div class="tool-grid">${t.related.map((s) => card(bySlug(s))).join('')}</div><p><a href="/tools/">See all free calculators</a></p></section>
` + foot + `<script src="${ver('tax.js')}"></script>
<script src="${ver('calc.js')}"></script>
</body>
</html>
`;
}

function hubPage() {
  const canonical = url('');
  const graph = [
    { '@type': 'CollectionPage', '@id': canonical + '#page', name: HUB.title, url: canonical, description: HUB.desc, inLanguage: 'en-PH', isPartOf: { '@id': SITE + '/#site' }, publisher: { '@id': SITE + '/#org' }, dateModified: UPDATED },
    crumbsLd([['KwentaKo', SITE + '/'], ['Free calculators', canonical]]),
    { '@type': 'ItemList', itemListElement: TOOLS.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, url: url(t.slug) })) },
  ];
  return head({ title: HUB.title, desc: HUB.desc, canonical, graph }) + `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">KwentaKo</a> › <span>Free calculators</span></nav>
<h1>${esc(HUB.h1)}</h1>
<p class="lead">${esc(HUB.lead)}</p>
${HUB.groups.map((g) => `<section class="more"><h2>${esc(g)}</h2><div class="tool-grid">${TOOLS.filter((t) => t.group === g).map(card).join('')}</div></section>`).join('\n')}
${cta}` + foot + `</body>
</html>
`;
}

const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[SITE + '/', url(''), ...TOOLS.map((t) => url(t.slug)), SITE + '/terms.html', SITE + '/privacy.html'].map((u) => `  <url><loc>${u}</loc><lastmod>${UPDATED}</lastmod></url>`).join('\n')}
</urlset>
`;

// Checks that would otherwise only show up as a poor search result
const seen = new Set();
for (const t of [...TOOLS, HUB]) {
  const full = t.title + ' | KwentaKo';
  if (seen.has(t.title)) throw new Error('Two pages share the title: ' + t.title); seen.add(t.title);
  if (full.length > 75) throw new Error(`Title too long (${full.length}): ${full}`);
  if (t.desc.length < 110 || t.desc.length > 160) throw new Error(`Description must be 110 to 160 characters (${t.desc.length}): ${t.title}`);
}
for (const t of TOOLS) { if (!K.CALCS[t.calc]) throw new Error('No such calculator: ' + t.calc); if (!HUB.groups.includes(t.group)) throw new Error('No such group: ' + t.group); t.related.forEach(bySlug); }

const files = { 'tools/index.html': hubPage(), 'sitemap.xml': sitemap() };
for (const t of TOOLS) files[`tools/${t.slug}/index.html`] = toolPage(t);
let stale = 0;
for (const [rel, content] of Object.entries(files)) {
  const file = path.join(PUB, rel), old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (old !== null && lf(old) === content) continue;
  stale++;
  if (check) { console.error('Out of date: public/' + rel); continue; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, old !== null && old.includes('\r\n') ? content.replace(/\n/g, '\r\n') : content); // an existing file keeps its line endings
  console.log('wrote public/' + rel);
}
// A page on disk that is no longer in the list would stay public and indexed
const dirs = fs.existsSync(path.join(PUB, 'tools')) ? fs.readdirSync(path.join(PUB, 'tools'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
for (const d of dirs) if (!TOOLS.some((t) => t.slug === d)) { stale++; console.error(`public/tools/${d} is not in seo/pages.mjs: delete the folder or add the page`); }
if (check && stale) { console.error('Run: node seo/build.mjs'); process.exit(1); }
console.log(check ? `Public pages are up to date (${Object.keys(files).length} files).` : `${stale} file(s) written, ${Object.keys(files).length - stale} already up to date.`);
if (!check && dirs.some((d) => !TOOLS.some((t) => t.slug === d))) process.exit(1);
