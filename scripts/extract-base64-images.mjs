#!/usr/bin/env node
/**
 * Extracts inline data:image/*;base64,... strings from .central_store.json
 * into content-addressed files under .media_store/ and replaces them with
 * /api/media/<sha256>.<ext> URLs.
 *
 * This drastically shrinks DB/JSON payloads and prevents Supabase egress spikes.
 * Safe to run multiple times (idempotent).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const storePath = path.resolve(process.cwd(), '.central_store.json');
const mediaDir = path.resolve(process.cwd(), '.media_store');

if (!fs.existsSync(storePath)) {
  console.log('No .central_store.json found — nothing to extract.');
  process.exit(0);
}

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

const DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s;

let extractedCount = 0;
let reusedCount = 0;

function walk(node) {
  if (typeof node === 'string') {
    const match = node.match(DATA_URL_RE);
    if (!match) return node;

    const mime = match[1].toLowerCase();
    const ext = MIME_TO_EXT[mime] || 'bin';
    const buffer = Buffer.from(match[2], 'base64');
    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 24);
    const filename = `${hash}.${ext}`;
    const dest = path.join(mediaDir, filename);

    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }
    if (!fs.existsSync(dest)) {
      fs.writeFileSync(dest, buffer);
      extractedCount++;
    } else {
      reusedCount++;
    }
    return `/api/media/${filename}`;
  }

  if (Array.isArray(node)) {
    return node.map(walk);
  }

  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = walk(v);
    }
    return out;
  }

  return node;
}

const beforeBytes = fs.statSync(storePath).size;
const raw = fs.readFileSync(storePath, 'utf-8');
const data = JSON.parse(raw);
const updated = walk(data);
fs.writeFileSync(storePath, JSON.stringify(updated, null, 2), 'utf-8');
const afterBytes = fs.statSync(storePath).size;

console.log(`Extracted ${extractedCount} new image(s), deduplicated ${reusedCount} existing image(s).`);
console.log(`.central_store.json: ${(beforeBytes / 1024 / 1024).toFixed(2)} MB -> ${(afterBytes / 1024 / 1024).toFixed(2)} MB`);
