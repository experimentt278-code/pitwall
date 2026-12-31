#!/usr/bin/env node
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction, LAMPORTS_PER_SOL } from '@solana/web3.js';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const RPC = process.env.PITWALL_RPC || 'https://api.devnet.solana.com';
const KEY_PATH = process.env.PITWALL_KEYPAIR || path.join(process.env.HOME, '.pitwall', 'keypair.json');
const CLUSTER = RPC.includes('devnet') ? 'devnet' : RPC.includes('localhost') || RPC.includes('127.0.0.1') ? 'local' : 'mainnet-beta';

function loadKey() {
  const raw = JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function explorer(sig) {
  return CLUSTER === 'local' ? `local:${sig}` : `https://explorer.solana.com/tx/${sig}?cluster=${CLUSTER}`;
}

async function post(args) {
  const conn = new Connection(RPC, 'confirmed');
  const kp = loadKey();
  const title = args.title || 'untitled';
  const note = args.note || '';
  let hash, artifact = args.file || null;
  if (artifact) hash = sha256(fs.readFileSync(artifact));
  else hash = sha256(Buffer.from(note, 'utf8'));
  const entry = { v: 1, app: 'pitwall', ts: new Date().toISOString(), title, sha256: hash, artifact: artifact ? path.basename(artifact) : null, note };
  const data = Buffer.from(JSON.stringify(entry), 'utf8');
  const ix = new TransactionInstruction({ keys: [], programId: MEMO_PROGRAM, data });
  const tx = new Transaction().add(ix);
  const sig = await sendAndConfirmTransaction(conn, tx, [kp], { commitment: 'confirmed' });
  const parsed = await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  console.log(`entry posted`);
  console.log(`  title      ${title}`);
  console.log(`  sha256     ${hash}`);
  console.log(`  bytes      ${data.length} on chain`);
  console.log(`  fee        ${parsed.meta.fee} lamports`);
  console.log(`  signature  ${sig}`);
  console.log(`  explorer   ${explorer(sig)}`);
}

async function list(args) {
  const conn = new Connection(RPC, 'confirmed');
  const kp = loadKey();
  const sigs = await conn.getSignaturesForAddress(kp.publicKey, { limit: Number(args.limit || 10) });
  if (!sigs.length) { console.log('no entries yet'); return; }
  console.log(`${sigs.length} entries for ${kp.publicKey.toBase58()} on ${CLUSTER}`);
  for (const s of sigs.reverse()) {
    const tx = await conn.getTransaction(s.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    const raw = tx?.transaction.message.compiledInstructions[0]?.data;
    let e = {};
    try { e = JSON.parse(Buffer.from(raw).toString('utf8')); } catch {}
    if (e.app !== 'pitwall') continue;
    console.log(`  ${e.ts || s.blockTime}  ${e.title || '?'}  ${(e.sha256 || '').slice(0, 12)}...  ${s.signature.slice(0, 16)}...`);
  }
}

function fmtMs(ns) { return (Number(ns) / 1e6).toFixed(1); }

async function verify(args) {
  const t0 = process.hrtime.bigint();
  let entry, anchor;
  if (args.entry) {
    const snap = JSON.parse(fs.readFileSync(args.entry, 'utf8'));
    const idx = Number(args.index || 0);
    entry = (snap.entries || [])[idx];
    if (!entry) { console.log(`no entry at index ${idx} in ${args.entry}`); process.exit(1); }
    anchor = `${path.basename(args.entry)} entry ${idx} (${snap.cluster}, exported ${snap.generatedAt})`;
  } else if (args.hash) {
    entry = { title: '(hash given on the command line)', sha256: String(args.hash).trim().toLowerCase() };
    anchor = 'hash you supplied';
  } else {
    if (!args.sig) { console.log('usage: pitwall verify --sig <signature> --file <path>'); console.log('       pitwall verify --entry <entries.json> --index <n> --file <path>'); console.log('       pitwall verify --hash <sha256> --file <path>'); process.exit(1); }
    const conn = new Connection(RPC, 'confirmed');
    const tx = await conn.getTransaction(args.sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    if (!tx) { console.log('transaction not found'); process.exit(1); }
    const raw = tx.transaction.message.compiledInstructions[0]?.data;
    entry = JSON.parse(Buffer.from(raw).toString('utf8'));
    anchor = `${args.sig.slice(0, 20)}... on ${CLUSTER}`;
  }
  console.log('pitwall verify');
  console.log(`  anchor     ${anchor}`);
  console.log(`  title      ${entry.title}`);
  console.log(`  anchored   ${entry.sha256}`);
  let ok = null;
  if (args.file) {
    const local = sha256(fs.readFileSync(args.file));
    ok = local === entry.sha256;
    console.log(`  file       ${args.file}`);
    console.log(`  sha256     ${local}`);
  }
  const ms = fmtMs(process.hrtime.bigint() - t0);
  console.log(`  result     ${ok === null ? 'hash only, no file given' : ok ? 'MATCH - this file is the one that was anchored' : 'NO MATCH - this file differs from the anchored hash'}`);
  console.log(`  checked in ${ms} ms`);
  if (ok === false) process.exitCode = 2;
}

async function checkUrl(url, expect) {
  const t1 = process.hrtime.bigint();
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    const h = sha256(buf);
    return { ok: h === expect, hash: h, ms: fmtMs(process.hrtime.bigint() - t1), err: null };
  } catch (err) {
    return { ok: false, hash: null, ms: fmtMs(process.hrtime.bigint() - t1), err: err.message };
  }
}

async function pool(jobs, limit) {
  const out = new Array(jobs.length);
  let next = 0;
  const workers = new Array(Math.max(1, Math.min(limit, jobs.length))).fill(0).map(async () => {
    while (true) {
      const i = next++;
      if (i >= jobs.length) return;
      out[i] = await jobs[i]();
    }
  });
  await Promise.all(workers);
  return out;
}

async function verifyAll(args) {
  const t0 = process.hrtime.bigint();
  const snapPath = args.entry || 'docs/entries.json';
  const pinsPath = args.pins || 'docs/pins.json';
  const conc = Number(args.concurrency || 4);
  const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  const pins = JSON.parse(fs.readFileSync(pinsPath, 'utf8'));
  const entries = snap.entries || [];
  const files = pins.files || {};

  if (args.bench) {
    const n = Number(args.bench);
    const src = [];
    for (const e of entries) {
      const pin = pins[e.sha256];
      if (e.artifact && pin) src.push({ url: `https://raw.githubusercontent.com/${pin.repo}/${pin.commit}/${pin.artifact || e.artifact}`, sha: e.sha256 });
    }
    for (const key of Object.keys(files)) {
      const rec = files[key];
      src.push({ url: `https://raw.githubusercontent.com/${rec.repo}/${rec.commit}/${rec.artifact}`, sha: rec.sha256 });
    }
    if (!src.length) { console.log('nothing pinned to bench against'); return; }
    const jobs = [];
    for (let i = 0; i < n; i++) {
      const item = src[i % src.length];
      jobs.push(() => checkUrl(item.url, item.sha));
    }
    console.log(`pitwall verify-all --bench ${n}`);
    console.log(`  note       synthetic: ${n} checks drawn from the ${src.length} real pins, so this times the reader's fetch cost, not ${n} distinct anchors`);
    for (const limit of [1, conc]) {
      const b0 = process.hrtime.bigint();
      const res = await pool(jobs, limit);
      const total = fmtMs(process.hrtime.bigint() - b0);
      const ok = res.filter(r => r.ok).length;
      const bad = res.length - ok;
      console.log(`  ${String(limit).padStart(2)} in flight  ${ok} match, ${bad} failed  ${total} ms  (${(Number(total) / res.length).toFixed(1)} ms per check)`);
    }
    return;
  }

  console.log('pitwall verify-all');
  console.log(`  snapshot   ${snapPath} (${snap.cluster}, exported ${snap.generatedAt})`);
  console.log(`  entries    ${entries.length}`);
  const jobs = [];
  const labels = [];
  let skipped = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const pin = pins[e.sha256];
    if (!e.artifact || !pin) {
      skipped++;
      labels.push(`  ${i + 1}/${entries.length}  SKIP      ${e.title} (${!e.artifact ? 'note only, no artifact' : 'no pinned commit'})`);
      jobs.push(null);
      continue;
    }
    labels.push(null);
    const url = `https://raw.githubusercontent.com/${pin.repo}/${pin.commit}/${pin.artifact || e.artifact}`;
    jobs.push({ kind: 'entry', label: `${e.title}  @${pin.commit}`, url, sha: e.sha256, idx: i });
  }
  const fileKeys = Object.keys(files);
  const fileStart = jobs.length;
  for (const key of fileKeys) {
    const rec = files[key];
    jobs.push({ kind: 'file', label: key, url: `https://raw.githubusercontent.com/${rec.repo}/${rec.commit}/${rec.artifact}`, sha: rec.sha256 });
  }
  const cachePath = args.cache || '.pitwall-cache.json';
  const maxAgeMs = Number(args['max-age'] || 24) * 3600 * 1000;
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(cachePath, 'utf8')); } catch {}
  const now = Date.now();
  const keyOf = (job) => `${job.kind}:${job.sha}:${job.url}`;
  let cachedCount = 0;
  const runnable = jobs.map(j => {
    if (!j) return null;
    const c = cache[keyOf(j)];
    if (c && c.sha === j.sha && c.url === j.url && (now - c.at) < maxAgeMs) {
      cachedCount++;
      j.cached = true;
      return () => Promise.resolve({ ok: true, cached: true, hash: j.sha, ms: '0.0', err: null });
    }
    return () => checkUrl(j.url, j.sha);
  });
  const trials = Math.max(1, Number(args.trials || 1));
  const trialMs = [];
  let results;
  for (let t = 0; t < trials; t++) {
    const tStart = process.hrtime.bigint();
    const jobsT = trials > 1 ? jobs.map(j => (j ? () => checkUrl(j.url, j.sha) : null)) : runnable;
    results = await pool(jobsT.filter(Boolean), conc);
    trialMs.push(Number(fmtMs(process.hrtime.bigint() - tStart)));
  }
  const sorted = [...trialMs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const ri0 = [];
  { let k = 0; for (let i = 0; i < jobs.length; i++) ri0[i] = jobs[i] ? k++ : -1; }
  let ri = 0, ok = 0, bad = 0, fok = 0, fbad = 0;
  for (let i = 0; i < jobs.length; i++) {
    if (i === fileStart && fileKeys.length) console.log(`  files      ${fileKeys.length} (versions the log names)`);
    if (labels[i] !== null && labels[i] !== undefined) { console.log(labels[i]); continue; }
    const job = jobs[i];
    const r = results[ri++];
    if (!r) continue;
    const tag = i < fileStart ? `${i + 1}/${entries.length}` : `${i - fileStart + 1}/${fileKeys.length}`;
    if (r.err) {
      if (job.kind === 'entry') bad++; else fbad++;
      console.log(`  ${tag}  ERROR     ${job.label} - ${r.err}`);
      continue;
    }
    if (r.ok) { if (job.kind === 'entry') ok++; else fok++; } else { if (job.kind === 'entry') bad++; else fbad++; }
    if (r.cached) {
      console.log(`  ${tag}  CACHED    ${job.label}  checked less than ${Number(args['max-age'] || 24)}h ago`);
      continue;
    }
    console.log(`  ${tag}  ${r.ok ? 'MATCH   ' : 'NO MATCH'}  ${job.label}  ${r.hash.slice(0, 12)}...  ${r.ms} ms`);
  }
  const next = {};
  for (const j of jobs) {
    if (!j) continue;
    const k = keyOf(j);
    next[k] = (j.cached && cache[k]) ? cache[k] : { sha: j.sha, url: j.url, at: now };
  }
  try { fs.writeFileSync(cachePath, JSON.stringify(next, null, 2)); } catch {}
  const ms = trials > 1 ? median.toFixed(1) : fmtMs(process.hrtime.bigint() - t0);
  const totalOk = ok + fok, totalBad = bad + fbad;
  console.log(`  result     ${totalOk} match, ${totalBad} failed, ${skipped} skipped`);
  if (fileKeys.length) console.log(`             ${ok} anchored entries, ${fok} published files`);
  if (cachedCount) console.log(`  cache      ${cachedCount} of ${jobs.filter(Boolean).length} skipped, same hash and same URL, checked under ${Number(args['max-age'] || 24)}h ago (${cachePath})`);
  if (trials > 1) {
    console.log(`  trials     ${trialMs.map(x => x.toFixed(1)).join(' / ')} ms (network, cache ignored)`);
    console.log(`  median     ${median.toFixed(1)} ms over ${trials} trials at ${conc} in flight`);
  } else {
    console.log(`  checked in ${ms} ms at ${conc} in flight`);
  }
  if (args.report) {
    const self = sha256(fs.readFileSync(new URL(import.meta.url)));
    const rows = [];
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      if (!j) continue;
      const r = results[ri0[i]];
      rows.push({ label: j.label, kind: j.kind, url: j.url, ok: !!r && r.ok && !r.err, source: j.cached ? 'cache' : 'network', ms: r ? r.ms : null, err: r && r.err ? r.err : null });
    }
    const report = {
      checkedAt: new Date(now).toISOString(),
      tool: { file: 'pitwall.mjs', sha256: self },
      inputs: {
        entries: { path: snapPath, sha256: sha256(fs.readFileSync(snapPath)) },
        pins: { path: pinsPath, sha256: sha256(fs.readFileSync(pinsPath)) },
      },
      snapshot: snapPath, pins: pinsPath, cluster: snap.cluster,
      maxAgeHours: Number(args['max-age'] || 24),
      coverage: { anchoredEntries: ok + bad, publishedFiles: fileKeys.length, skipped },
      counts: { match: totalOk, failed: totalBad, skipped, cached: cachedCount },
      ms: Number(ms),
      trials: trials > 1 ? { runs: trialMs.map(x => Number(x.toFixed(1))), median: Number(median.toFixed(1)) } : null,
      checks: rows,
    };
    fs.writeFileSync(args.report, JSON.stringify(report, null, 2));
    console.log(`  report     ${args.report} (${totalOk} match, ${totalBad} failed, tool sha256 ${self.slice(0, 12)}...)`);
  }
  if (totalBad) process.exitCode = 2;
}

async function exportJson(args) {
  const conn = new Connection(RPC, 'confirmed');
  const kp = loadKey();
  const sigs = await conn.getSignaturesForAddress(kp.publicKey, { limit: Number(args.limit || 50) });
  const entries = [];
  for (const s of sigs) {
    const tx = await conn.getTransaction(s.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    const raw = tx?.transaction.message.compiledInstructions[0]?.data;
    let e = null;
    try { e = JSON.parse(Buffer.from(raw).toString('utf8')); } catch {}
    if (!e || e.app !== 'pitwall') continue;
    entries.push({ ...e, signature: s.signature, slot: s.slot, explorer: explorer(s.signature) });
  }
  entries.sort((a,b)=> (a.ts < b.ts ? -1 : 1));
  const out = { generatedAt: new Date().toISOString(), cluster: CLUSTER, wallet: kp.publicKey.toBase58(), entries };
  const target = args.out || 'entries.json';
  fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(out, null, 2));
  console.log(`exported ${entries.length} entries to ${target}`);
}

async function preflight(args) {
  const t0 = process.hrtime.bigint();
  const rpc = args.rpc || RPC;
  const conn = new Connection(rpc, 'confirmed');
  const out = [];
  let version = null, rpcMs = null, rpcErr = null;
  try {
    const t1 = process.hrtime.bigint();
    version = await conn.getVersion();
    rpcMs = fmtMs(process.hrtime.bigint() - t1);
  } catch (e) { rpcErr = e.message; }
  let wallet = null, keyErr = null;
  try { wallet = loadKey().publicKey.toBase58(); } catch (e) { keyErr = e.message; }
  let balance = null;
  if (wallet && !rpcErr) {
    try { balance = (await conn.getBalance(new PublicKey(wallet))) / LAMPORTS_PER_SOL; } catch (e) { balance = null; }
  }
  const cluster = rpc.includes('devnet') ? 'devnet' : rpc.includes('localhost') || rpc.includes('127.0.0.1') ? 'local' : 'mainnet-beta';
  const blockers = [];
  if (rpcErr) blockers.push('RPC unreachable: ' + rpcErr);
  if (keyErr) blockers.push('no keypair at ' + KEY_PATH);
  if (balance === 0) blockers.push('balance 0 SOL: cannot pay a transaction fee');
  if (cluster === 'local') blockers.push('cluster is local: entries prove the mechanism to you and nothing to a stranger');
  const ms = fmtMs(process.hrtime.bigint() - t0);
  console.log('pitwall preflight');
  console.log(`  rpc        ${rpc}`);
  console.log(`  cluster    ${cluster}`);
  console.log(`  reachable  ${rpcErr ? 'NO - ' + rpcErr : 'yes, getVersion in ' + rpcMs + ' ms' + (version ? ' (solana-core ' + version['solana-core'] + ')' : '')}`);
  console.log(`  wallet     ${wallet ? wallet : 'none' + (keyErr ? ' (' + keyErr + ')' : '')}`);
  console.log(`  balance    ${balance === null ? 'unknown' : balance + ' SOL'}`);
  console.log(`  verdict    ${blockers.length ? 'cannot anchor - ' + blockers.length + ' blocker(s)' : 'ready to anchor'}`);
  for (const b of blockers) console.log(`             - ${b}`);
  console.log(`  checked in ${ms} ms`);
  if (blockers.length) process.exitCode = 2;
}

const [cmd, ...rest] = process.argv.slice(2);
const args = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) { args[rest[i].slice(2)] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; }
}
if (cmd === 'post') await post(args);
else if (cmd === 'list') await list(args);
else if (cmd === 'verify') await verify(args);
else if (cmd === 'verify-all') await verifyAll(args);
else if (cmd === 'export') await exportJson(args);
else if (cmd === 'preflight') await preflight(args);
else { console.log('usage: pitwall post|list|verify|verify-all|export|preflight [options]'); process.exit(1); }
