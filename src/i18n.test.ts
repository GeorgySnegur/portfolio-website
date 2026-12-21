import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectLang, strings } from './i18n';

const PAGES = [
  'index.html',
  'projects/inksync/index.html',
  'projects/infra/index.html',
];

const pages = PAGES.map((page) => ({
  page,
  html: readFileSync(resolve(import.meta.dirname, '..', page), 'utf8'),
}));

const html = pages.map((p) => p.html).join('\n');

function keysUsedInHtml(): string[] {
  const keys = new Set<string>();
  for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) keys.add(m[1]);
  for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
    for (const pair of m[1].split(';')) keys.add(pair.split(':')[1].trim());
  }
  return [...keys];
}

describe('translations', () => {
  it('English and German have the same keys', () => {
    expect(Object.keys(strings.de).sort()).toEqual(
      Object.keys(strings.en).sort(),
    );
  });

  it('every key used in the pages exists', () => {
    for (const key of keysUsedInHtml()) {
      expect(strings.en, key).toHaveProperty([key]);
      expect(strings.de, key).toHaveProperty([key]);
    }
  });

  it('no text uses the long dash (house rule)', () => {
    const all = [
      html,
      ...Object.values(strings.en),
      ...Object.values(strings.de),
    ];
    for (const text of all) expect(text).not.toMatch(/[–—]/);
  });
});

describe('project pages', () => {
  it('each page has its own title key', () => {
    for (const { page, html: pageHtml } of pages.slice(1)) {
      const key = pageHtml.match(/data-i18n-title="([^"]+)"/)?.[1];
      expect(key, page).toBeDefined();
      expect(strings.en, page).toHaveProperty([key!]);
      expect(strings.de, page).toHaveProperty([key!]);
    }
  });

  it('main page links to each project page', () => {
    for (const { page } of pages.slice(1)) {
      const url = '/' + page.replace('index.html', '');
      expect(pages[0].html).toContain(`href="${url}"`);
    }
  });
});

describe('detectLang', () => {
  it('uses a saved choice first', () => {
    expect(detectLang(['de-AT'], 'en')).toBe('en');
  });

  it('falls back to the browser language list', () => {
    expect(detectLang(['de-AT', 'en'], null)).toBe('de');
    expect(detectLang(['fr-FR', 'de'], null)).toBe('de');
    expect(detectLang(['en-GB'], null)).toBe('en');
  });

  it('defaults to English', () => {
    expect(detectLang(['fr', 'it'], null)).toBe('en');
    expect(detectLang([], 'xx')).toBe('en');
  });
});

describe('links', () => {
  it('external links use https', () => {
    for (const m of html.matchAll(/href="(http[^"]*)"/g)) {
      expect(m[1].startsWith('https://')).toBe(true);
    }
  });
});

describe('CV files', () => {
  it('each language links a CV that exists in public/', () => {
    for (const lang of ['en', 'de'] as const) {
      const file = strings[lang]['contact.cvFile'];
      const path = resolve(import.meta.dirname, '../public', file.slice(1));
      expect(existsSync(path), path).toBe(true);
    }
  });
});

describe('privacy: nothing loaded from third parties', () => {
  const css = readFileSync(resolve(import.meta.dirname, 'style.css'), 'utf8');

  it('no Google Fonts or other font CDNs', () => {
    for (const text of [html, css]) {
      expect(text).not.toMatch(
        /fonts\.(googleapis|gstatic)\.com|use\.typekit|fonts\.bunny/,
      );
    }
  });

  it('no external scripts, stylesheets or CSS urls (except GoatCounter analytics)', () => {
    // GoatCounter (gc.zgo.at) is the one allowed exception: cookie-less,
    // no personal data, open-source analytics. Everything else must stay local.
    expect(html).not.toMatch(
      /<script[^>]+src="(?:https?:)?\/\/(?!gc\.zgo\.at\/)/,
    );
    expect(html).not.toMatch(
      /<link[^>]+rel="stylesheet"[^>]+href="(https?:)?\/\//,
    );
    expect(css).not.toMatch(/url\(\s*['"]?(https?:)?\/\//);
    expect(css).not.toMatch(/@import/);
  });
});
