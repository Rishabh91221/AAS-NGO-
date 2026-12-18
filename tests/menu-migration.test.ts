// The live-menu migration adds its links once, and never past the navigation limit.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTestDb } from './helpers';

const sql = readFileSync(join(process.cwd(), 'migrations/0019_site_menu.sql'), 'utf8');

function migrateMenu(navCount: number): { href: string }[] {
  const db = createTestDb();
  const nav = Array.from({ length: navCount }, (_, i) => ({ label: { en: `Item ${i}`, hi: `आइटम ${i}` }, href: `/page-${i}` }));
  db.raw.prepare(`UPDATE site_config SET published_json = ? WHERE id = 'site'`).run(JSON.stringify({ header: { nav } }));
  db.raw.exec(sql);
  const row = db.raw.prepare(`SELECT published_json FROM site_config WHERE id = 'site'`).get() as { published_json: string };
  return JSON.parse(row.published_json).header.nav as { href: string }[];
}

describe('live menu migration', () => {
  it('adds Gallery, Stories and People to a short menu', () => {
    const hrefs = migrateMenu(7).map((n) => n.href);
    expect(hrefs).toEqual(expect.arrayContaining(['/gallery', '/stories', '/people']));
    expect(hrefs).toHaveLength(10);
  });

  it('never pushes the menu past the 12-item limit', () => {
    const nav = migrateMenu(10);
    expect(nav.length).toBeLessThanOrEqual(12);
    expect(nav).toHaveLength(12);
  });

  it('leaves a full menu unchanged', () => {
    expect(migrateMenu(12)).toHaveLength(12);
  });
});
