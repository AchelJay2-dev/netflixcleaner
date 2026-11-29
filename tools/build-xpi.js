// Construit dist/netflixcleaner.xpi à partir d'une liste blanche : manifest.json, src/, popup/ et icons/ s'il existe.
// Aucune dépendance : archive zip sans compression écrite à la main. Usage : node tools/build-xpi.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist', 'netflixcleaner.xpi');
// Seuls ces chemins (fichier ou dossier, relatifs à la racine) entrent dans l'archive.
const INCLUDE = ['manifest.json', 'src', 'popup', 'icons'];

// Fichiers embarqués, triés, chemins relatifs en « / ». Un élément absent est ignoré ;
// les noms cachés (commençant par un point) et _sauvegardes sont exclus.
function listEntries(root = ROOT) {
  const out = [];
  const walk = (rel) => {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) return;
    if (fs.statSync(full).isDirectory()) {
      for (const name of fs.readdirSync(full)) {
        if (name.startsWith('.') || name.startsWith('_sauvegardes')) continue;
        walk(`${rel}/${name}`);
      }
    } else {
      out.push(rel);
    }
  };
  for (const item of INCLUDE) walk(item);
  return out.sort();
}

// CRC-32 (polynôme 0xEDB88320), requis par le format zip.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Zip sans compression (méthode 0), date fixe 1980-01-01 : sortie déterministe, drapeau UTF-8 sur les noms.
function zipStored(files) {
  const DOS_DATE = (0 << 9) | (1 << 5) | 1;
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += 30 + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

function buildXpi(root = ROOT, out = OUT) {
  const files = listEntries(root).map((name) => ({ name, data: fs.readFileSync(path.join(root, name)) }));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, zipStored(files));
  return files.map((f) => f.name);
}

module.exports = { listEntries, buildXpi };

if (require.main === module) {
  const names = buildXpi();
  console.log(`${OUT} : ${names.length} fichiers`);
}
