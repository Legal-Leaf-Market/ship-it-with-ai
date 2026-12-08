// Generate crawlable article pages from the library's embedded article data.
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../public/', import.meta.url);
const library = fs.readFileSync(new URL('articles/index.html', root), 'utf8');
const data = library.match(/const ARTICLES = \[[\s\S]*?\n    \];/);
if (!data) throw new Error('Article data not found');
const articles = vm.runInNewContext(data[0].replace('const ARTICLES =', ''));
const demos = fs.readFileSync(new URL('demos/index.html', root), 'utf8');
const header = demos.match(/<header class="top">[\s\S]*?<\/header>/)[0]
  .replaceAll(' aria-current="page"', '')
  .replaceAll('href="/articles/"', 'href="/articles/" aria-current="page"');
const footer = demos.match(/<footer>[\s\S]*?<\/footer>/)[0];
const origin = 'https://shipitwithai.heartofcolumbus.shop';
const escape = s => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
for (const article of articles) {
  const url = `${origin}/articles/${article.slug}/`;
  const title = escape(`${article.title} | Ship It With AI`);
  const description = escape(article.subtitle);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<meta property="og:site_name" content="Ship It With AI">
<meta property="og:type" content="article">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${origin}/images/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&amp;family=IBM+Plex+Mono:wght@500&amp;family=Inter:wght@400;600&amp;display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/site.css">
<link rel="stylesheet" href="/assets/learn.css">
<link rel="stylesheet" href="/articles/article.css">
<script src="/assets/menu.js" defer></script>
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', headline: article.title, description: article.subtitle, mainEntityOfPage: url }).replaceAll('<', '\\u003c')}</script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${header}
<main id="main">
<section class="dark page-intro"><div class="wrap">
<a class="back-link" href="/articles/">All articles</a>
<p class="eyebrow">${escape(article.categoryLabel)} · ${escape(article.readTime)}</p>
<h1>${escape(article.title)}</h1>
<p class="lede">${escape(article.subtitle)}</p>
</div></section>
<section><div class="wrap static-article">
<article class="article-prose">${article.bodyHtml}</article>
<div class="static-topic-actions">
<h2>Put the idea to work</h2>
<a class="btn" href="/demos/projection-dashboard/?topic=${article.slug}">Explore the projection dashboard</a>
<a href="/?topic=${article.slug}#project-brief">Build a project brief from this topic</a>
<p><a href="/articles/#${article.slug}">Open LinkedIn Share Studio</a></p>
</div>
</div></section>
</main>
${footer}
</body>
</html>
`;
  const dir = new URL(`articles/${article.slug}/`, root);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(new URL('index.html', dir), html);
}
