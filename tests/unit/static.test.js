// Garde-fous statiques : manifeste et sources (pas de mot de passe, pas de réseau).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');

// Liste récursivement les fichiers des dossiers donnés (relatifs à la racine)
// dont l'extension figure dans exts. Un dossier absent est ignoré.
function listFiles(dirs, exts) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
    }
  };
  for (const d of dirs) {
    const full = path.join(ROOT, d);
    if (fs.existsSync(full)) walk(full);
  }
  return out;
}

test('manifest : MV3, id gecko, permissions minimales', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(m.manifest_version, 3);
  assert.equal(m.name, 'NetflixCleaner');
  assert.equal(m.action.default_title, 'NetflixCleaner');
  assert.deepEqual(m.icons, { 16: 'icons/icon.svg', 48: 'icons/icon.svg', 96: 'icons/icon.svg' });
  assert.deepEqual(m.action.default_icon, { 16: 'icons/icon.svg', 48: 'icons/icon.svg' });
  const icon = fs.readFileSync(path.join(ROOT, 'icons', 'icon.svg'), 'utf8');
  assert.match(icon, /<svg\b/);
  assert.doesNotMatch(icon, /<(?:image|use)\b[^>]*(?:href|xlink:href)\s*=\s*["'](?:https?:|\/\/)/i);
  const css = fs.readFileSync(path.join(ROOT, 'popup', 'popup.css'), 'utf8');
  assert.doesNotMatch(css, /@import\s+(?:url\()?\s*["']?https?:\/\//i);
  assert.doesNotMatch(css, /url\(\s*["']?https?:\/\//i);
  assert.equal(m.browser_specific_settings.gecko.id, 'neflixban@local');
  assert.deepEqual(m.permissions, ['storage']);
  assert.deepEqual(m.host_permissions, ['https://www.netflix.com/*']);
  assert.equal(m.action.default_popup, 'popup/popup.html');
});

test('manifest : ordre des content_scripts et déclenchement', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const cs = m.content_scripts[0];
  assert.deepEqual(cs.matches, ['https://www.netflix.com/*']);
  assert.equal(cs.run_at, 'document_idle');
  assert.deepEqual(cs.js, [
    'src/lib/normalize.js',
    'src/lib/match.js',
    'src/lib/queue.js',
    'src/lib/preparation.js',
    'src/lib/storage.js',
    'src/dom/selectors.js',
    'src/content/capture.js',
    'src/content/import.js',
    'src/content/restrictions.js',
    'src/content/main.js',
  ]);
  for (const f of cs.js) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `fichier manquant : ${f}`);
  }
});

test('sources : ni mot de passe, ni réseau', () => {
  const files = [...listFiles(['src'], ['.js']), ...listFiles(['popup'], ['.js', '.html'])];
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /password/i, f);
    assert.doesNotMatch(s, /\bfetch\b|XMLHttpRequest|sendBeacon/, f);
  }
});

test('popup : scripts chargés par src existants, aucun script inline (CSP)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'popup', 'popup.html'), 'utf8');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/i);
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(srcs.length > 0);
  for (const src of srcs) {
    assert.ok(fs.existsSync(path.join(ROOT, 'popup', src)), `fichier manquant : ${src}`);
  }
});

test('scripts de contenu : chargement dans une portée partagée', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  // Contexte sans module ni require : reproduit le chargement classique de Firefox.
  const ctx = vm.createContext({});
  for (const f of m.content_scripts[0].js) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  assert.equal(ctx.NB.normalize.normalizeTitle('L’A'), "l'a");
  assert.deepEqual(ctx.NB.match.matchProposal('a', ['A']), { kind: 'unique', index: 0 });
  assert.equal(typeof ctx.NB.queue.emptyQueue, 'function');
  assert.equal(typeof ctx.NB.preparation.runPreparation, 'function');
  assert.equal(typeof ctx.NB.storage.loadQueue, 'function');
  assert.deepEqual(Object.keys(ctx), ['NB']);
});
