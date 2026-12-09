// Prints the size of every JS and CSS file in the given folders, raw and
// compressed, and, for files with a source map, which packages and files the
// bytes come from. Uses only Node's own modules.
//
// Usage: node bundle-report.mjs <folder>...
import {readFileSync, readdirSync, statSync, existsSync} from 'node:fs';
import {join, relative} from 'node:path';
import {brotliCompressSync, gzipSync, constants} from 'node:zlib';

const roots = process.argv.slice(2);
const kb = bytes => (bytes / 1000).toFixed(2).padStart(10) + ' kB';

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(m?js|css)$/.test(name)) out.push(path);
  }
  return out;
}

const B64 =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

// Decodes one segment of source map mappings into numbers.
function decodeSegment(segment) {
  const values = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = B64_INDEX.get(char);
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
    } else {
      const negative = value & 1;
      value >>>= 1;
      values.push(negative ? -value : value);
      value = 0;
      shift = 0;
    }
  }
  return values;
}

function group(source) {
  const clean = source.replace(/^(\.\.\/)+/, '').replace(/^\/+/, '');
  const nm = clean.lastIndexOf('node_modules/');
  if (nm >= 0) {
    const rest = clean.slice(nm + 'node_modules/'.length).split('/');
    return rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  }
  const pkg = clean.match(/packages\/([^/]+)\//);
  if (pkg) return `packages/${pkg[1]}`;
  return clean.split('/').slice(0, 2).join('/');
}

function attribute(code, map) {
  const lines = code.split('\n');
  const bySource = new Map();
  let sourceIndex = 0;
  const mappingLines = map.mappings.split(';');
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line];
    const segments = (mappingLines[line] ?? '')
      .split(',')
      .filter(Boolean)
      .map(decodeSegment);
    let column = 0;
    const starts = [];
    for (const segment of segments) {
      column += segment[0];
      if (segment.length >= 4) {
        sourceIndex += segment[1];
        starts.push([column, sourceIndex]);
      } else {
        starts.push([column, -1]);
      }
    }
    for (let i = 0; i < starts.length; i++) {
      const [start, source] = starts[i];
      const end = i + 1 < starts.length ? starts[i + 1][0] : text.length;
      const name = source >= 0 ? map.sources[source] : '(no source)';
      bySource.set(name, (bySource.get(name) ?? 0) + Math.max(0, end - start));
    }
    if (starts.length === 0) {
      bySource.set(
        '(no source)',
        (bySource.get('(no source)') ?? 0) + text.length,
      );
    }
  }
  return bySource;
}

let total = 0;
let totalGzip = 0;
let totalBrotli = 0;
for (const root of roots) {
  if (!existsSync(root)) {
    console.log(`\n## ${root}: missing`);
    continue;
  }
  console.log(`\n## ${root}`);
  const files = walk(root).sort();
  for (const file of files) {
    const data = readFileSync(file);
    const gzip = gzipSync(data, {level: 9}).length;
    const brotli = brotliCompressSync(data, {
      params: {[constants.BROTLI_PARAM_QUALITY]: 11},
    }).length;
    total += data.length;
    totalGzip += gzip;
    totalBrotli += brotli;
    console.log(
      `SIZE ${relative(root, file).padEnd(60)} ${kb(data.length)} gzip ${kb(gzip)} brotli ${kb(brotli)}`,
    );
    const mapFile = `${file}.map`;
    if (!file.endsWith('.css') && existsSync(mapFile) && data.length > 20000) {
      const map = JSON.parse(readFileSync(mapFile, 'utf8'));
      const bySource = attribute(data.toString('utf8'), map);
      const byGroup = new Map();
      for (const [source, bytes] of bySource) {
        const name = group(source);
        byGroup.set(name, (byGroup.get(name) ?? 0) + bytes);
      }
      const top = (entries, count) =>
        [...entries].sort((a, b) => b[1] - a[1]).slice(0, count);
      for (const [name, bytes] of top(byGroup, 20)) {
        console.log(`  PKG  ${name.padEnd(56)} ${kb(bytes)}`);
      }
      for (const [name, bytes] of top(bySource, 25)) {
        console.log(`  FILE ${name.slice(-70).padEnd(70)} ${kb(bytes)}`);
      }
    }
  }
}
console.log(
  `\nTOTAL ${kb(total)} gzip ${kb(totalGzip)} brotli ${kb(totalBrotli)}`,
);
