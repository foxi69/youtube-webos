/**
 * The website's pages as they go out: the newest releases, which docs/assets/live.js
 * otherwise puts in, and the README's help table are written into the pages
 * themselves. Not every search engine runs scripts, and the table is kept in one
 * place, the README. .github/workflows/pages.yml runs this on its own copy of
 * docs/ before it publishes that, so nothing of it is ever committed.
 *
 *   node tools/site-static.mjs [docs folder] [repository folder]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HOME = '<loc>https://foxi69.github.io/youtube-webos/</loc>';

export function writeStatic(docs, root) {
  const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
  /** `page` with `text` in the place of `mark`, which it has to hold once. */
  const put = (page, mark, text) => {
    if (page.split(mark).length !== 2) throw new Error(`Not once in its page: ${mark}`);
    return page.replace(mark, () => text);
  };

  // A plain browser script; where there is no document it hands out its functions.
  const live = { exports: {} };
  new Function('module', read(docs, 'assets/live.js'))(live);
  const { newest, list, niceDate, inline } = live.exports;

  // Written by the step before, unless that failed.
  const stats = path.join(docs, 'stats.json');
  const latest = fs.existsSync(stats) ? JSON.parse(fs.readFileSync(stats, 'utf8')).latest : '';
  const rel = newest(read(root, 'CHANGELOG.md'), latest);
  const { version, date } = rel[0];
  const day = date.replace(/\//g, '-');
  // They go into the page's data and the list of pages as they are.
  if (!/^[\w.-]+ \d{4}-\d\d-\d\d$/.test(`${version} ${day}`)) throw new Error(`CHANGELOG.md, not a version and its date: ${version} ${date}`);

  let index = read(docs, 'index.html');
  index = put(index, '<div id="changelog-list"></div>', `<div id="changelog-list">${list(rel)}</div>`);
  index = put(index, ' hidden><i class="live"></i>Latest <b></b> · <span></span>',
    `><i class="live"></i>Latest <b>v${version}</b> · <span>${niceDate(date)}</span>`);
  index = put(index, '  "operatingSystem"', `  "softwareVersion": "${version}",\n  "dateModified": "${day}",\n  "operatingSystem"`);

  // As GitHub shows a cell: `\|` is a bar, and `#part` is a part of the README.
  const cell = (text) => inline(text.trim().replace(/\\\|/g, '|').replace(/\]\(#/g, '](README.md#'));
  const table = /^## .*Troubleshooting\n+\|.+\n\|[-:| ]+\n((?:\|.+\n)+)/m.exec(read(root, 'README.md'))[1];
  const rows = table.trim().split('\n').map((line) => {
    const [problem, answer] = line.slice(1, -1).split(/(?<!\\)\|/);
    return { id: problem.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), problem: cell(problem), answer: cell(answer) };
  });
  let help = read(docs, 'troubleshooting.html');
  help = put(help, '<ul id="problems"></ul>',
    `<ul id="problems">${rows.map((row) => `<li><a href="#${row.id}">${row.problem.replace(/<[^>]+>/g, '')}</a></li>`).join('')}</ul>`);
  help = put(help, /<div id="answers">.*<\/div>/.exec(help)?.[0] ?? '<div id="answers">',
    `<div id="answers">${rows.map((row) => `<section id="${row.id}"><h2>${row.problem}</h2><p>${row.answer}</p></section>`).join('')}</div>`);

  const map = put(read(docs, 'sitemap.xml'), HOME, `${HOME}<lastmod>${day}</lastmod>`);

  // All or nothing: a failure above leaves the pages as they were.
  fs.writeFileSync(path.join(docs, 'index.html'), index);
  fs.writeFileSync(path.join(docs, 'troubleshooting.html'), help);
  fs.writeFileSync(path.join(docs, 'sitemap.xml'), map);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeStatic(process.argv[2] || 'docs', process.argv[3] || '.');
