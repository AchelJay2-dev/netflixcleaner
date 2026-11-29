// Banc e2e hors ligne : les pages enregistrées de fixtures/ sont servies par Playwright,
// toute autre requête est abandonnée. Playwright n'est pas une dépendance du projet :
// il se charge depuis NB_PLAYWRIGHT (ou 'playwright') et Chromium depuis NB_CHROMIUM.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURES = path.join(ROOT, 'fixtures');
const SHIM = path.join(__dirname, 'browser-shim.js');

let playwright = null;
let loadError = null;
try {
  playwright = require(process.env.NB_PLAYWRIGHT || 'playwright');
} catch (err) {
  loadError = err;
}

// Raison de skip pour node:test, ou false quand le banc est utilisable.
const skipReason = playwright
  ? false
  : `Playwright introuvable (définir NB_PLAYWRIGHT) : contrôle e2e non lancé (${loadError.code || loadError.message})`;

// Lance Chromium, avec l'exécutable explicite si NB_CHROMIUM est défini.
function launchBrowser() {
  const opts = process.env.NB_CHROMIUM ? { executablePath: process.env.NB_CHROMIUM } : {};
  return playwright.chromium.launch(opts);
}

// Comme launchBrowser, mais un échec de lancement devient un message de skip au lieu d'une erreur.
async function tryLaunchBrowser() {
  try {
    return { browser: await launchBrowser() };
  } catch (err) {
    return { error: `Chromium indisponible : ${String(err.message).split('\n')[0]}` };
  }
}

// Fichiers des scripts de contenu, dans l'ordre du manifeste.
function contentScriptFiles() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  return manifest.content_scripts[0].js.map((f) => path.join(ROOT, f));
}

// Ouvre une fixture comme si elle était servie à l'URL netflix.com donnée, puis injecte
// le faux stockage et les scripts de contenu. transform(html) permet d'altérer la fixture avant service.
async function openFixture(page, fixtureName, url, transform = (html) => html) {
  const html = transform(fs.readFileSync(path.join(FIXTURES, fixtureName), 'utf8'));
  await openHtml(page, html, url);
}

// Sert un HTML brut à l'URL netflix.com donnée, sans lire de fixture, puis injecte le faux stockage et les scripts de contenu.
async function openHtml(page, html, url) {
  await page.route('**/*', (route) => {
    const req = route.request();
    if (req.url() === url && req.isNavigationRequest()) {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    }
    return route.abort();
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ path: SHIM });
  for (const file of contentScriptFiles()) {
    await page.addScriptTag({ path: file });
  }
}

// Valeurs attendues des fixtures (fixtures/expected.json, hors dépôt). Vide si le fichier manque.
const EXPECTED = path.join(FIXTURES, 'expected.json');
const expected = fs.existsSync(EXPECTED) ? JSON.parse(fs.readFileSync(EXPECTED, 'utf8')) : {};

// Raison de skip des e2e qui lisent les fixtures, ou false quand elles sont présentes.
const fixturesSkipReason = fs.existsSync(EXPECTED)
  ? false
  : `fixtures/expected.json absent (pages enregistrées non disponibles) : contrôle e2e non lancé`;

module.exports = { skipReason, fixturesSkipReason, expected, tryLaunchBrowser, openFixture, openHtml };
