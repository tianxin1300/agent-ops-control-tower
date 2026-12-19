#!/usr/bin/env node
'use strict';
import fs from 'node:fs';
import path from 'node:path';

const requiredCanary = process.env.SECRET_CANARY;
if (typeof requiredCanary !== 'string' || requiredCanary.length < 16) {
  console.error('FAIL: SECRET_CANARY is missing or too short; refusing to publish outputs.');
  process.exit(2);
}

const secretValues = [
  requiredCanary,
  process.env.OPENMANUS_USER_TOKEN,
  process.env.GH_TOKEN,
  process.env.GITHUB_TOKEN,
  process.env.CLOUDFLARE_API_TOKEN,
  process.env.CLOUDFLARE_API_KEY,
  process.env.CF_API_TOKEN,
  process.env.OPENROUTER_KEYS,
  process.env.WORKBENCH_E2E_SECRET,
  process.env.WORKER_TEST_TOKEN,
  process.env.BOOTSTRAP_SECRET
].filter(value => typeof value === 'string' && value.length >= 16);
const expandedValues = secretValues.flatMap(value =>
  value === process.env.OPENROUTER_KEYS
    ? [value, ...value.split(',').map(part => part.trim())]
    : [value]
);
const canaries = [...new Set(expandedValues.filter(value => value.length >= 16))];

const args = process.argv.slice(2);
const marker = args.indexOf('--paths');
if (marker < 0 || marker === args.length - 1) {
  console.error('FAIL: --paths requires at least one path; refusing to publish outputs.');
  process.exit(2);
}

const needles = canaries.map(value => Buffer.from(value, 'utf8'));
const leaks = [];
let scanned = 0;

function scanFile(file) {
  const data = fs.readFileSync(file);
  scanned += 1;
  if (needles.some(needle => data.indexOf(needle) !== -1)) leaks.push(file);
}

function walk(target) {
  const stat = fs.lstatSync(target);
  if (stat.isSymbolicLink()) {
    const error = new Error('symbolic link refused');
    error.code = 'SYMLINK';
    throw error;
  }
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) walk(path.join(target, entry));
  } else if (stat.isFile()) {
    scanFile(target);
  } else {
    const error = new Error('unsupported file type');
    error.code = 'UNSUPPORTED_FILE_TYPE';
    throw error;
  }
}

try {
  for (const root of args.slice(marker + 1)) walk(root);
  if (scanned === 0) {
    const error = new Error('no files inspected');
    error.code = 'EMPTY_SCAN';
    throw error;
  }
} catch (error) {
  console.error('FAIL: could not inspect output surface (' + (error.code || error.name) + '); refusing to publish outputs.');
  process.exit(2);
}

if (leaks.length) {
  console.error('FAIL: secret canary detected in ' + leaks.length + ' output file(s); publication blocked.');
  for (const file of leaks) console.error('- ' + file);
  process.exit(1);
}
console.log('PASS: secret canary absent from ' + scanned + ' inspected output file(s).');
