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

async function verifyAll(args) {
  const t0 = process.hrtime.bigint();
  const snapPath = args.entry || 'docs/entries.json';
  const pinsPath = args.pins || 'docs/pins.json';
  const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  const pins = JSON.parse(fs.readFileSync(pinsPath, 'utf8'));
  const entries = snap.entries || [];
  console.log('pitwall verify-all');
  console.log(`  snapshot   ${snapPath} (${snap.cluster}, exported ${snap.generatedAt})`);
  console.log(`  entries    ${entries.length}`);
  let ok = 0, bad = 0, skipped = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const pin = pins[e.sha256];
    if (!e.artifact || !pin) {
      skipped++;
      console.log(`  ${i + 1}/${entries.length}  SKIP      ${e.title} (${!e.artifact ? 'note only, no artifact' : 'no pinned commit'})`);
      continue;
    }
    const url = `https://raw.githubusercontent.com/${pin.repo}/${pin.commit}/${pin.artifact || e.artifact}`;
    const t1 = process.hrtime.bigint();
    let buf;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      buf = Buffer.from(await r.arrayBuffer());
    } catch (err) {
      bad++;
      console.log(`  ${i + 1}/${entries.length}  ERROR     ${e.title} - ${err.message}`);
      continue;
    }
    const h = sha256(buf);
    const ms = fmtMs(process.hrtime.bigint() - t1);
    const match = h === e.sha256;
    if (match) ok++; else bad++;
    console.log(`  ${i + 1}/${entries.length}  ${match ? 'MATCH   ' : 'NO MATCH'}  ${e.title}  @${pin.commit}  ${h.slice(0, 12)}...  ${ms} ms`);
  }
  const files = pins.files || {};
  const fileKeys = Object.keys(files);
  let fok = 0, fbad = 0;
  if (fileKeys.length) {
    console.log(`  files      ${fileKeys.length} (versions the log names)`);
    for (let i = 0; i < fileKeys.length; i++) {
      const key = fileKeys[i];
      const rec = files[key];
      const url = `https://raw.githubusercontent.com/${rec.repo}/${rec.commit}/${rec.artifact}`;
      const t1 = process.hrtime.bigint();
      let buf;
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        buf = Buffer.from(await r.arrayBuffer());
      } catch (err) {
        fbad++;
        console.log(`  ${i + 1}/${fileKeys.length}  ERROR     ${key} - ${err.message}`);
        continue;
      }
      const h = sha256(buf);
      const fms = fmtMs(process.hrtime.bigint() - t1);
      const match = h === rec.sha256;
      if (match) fok++; else fbad++;
      console.log(`  ${i + 1}/${fileKeys.length}  ${match ? 'MATCH   ' : 'NO MATCH'}  ${key}  ${h.slice(0, 12)}...  ${fms} ms`);
    }
  }
  const ms = fmtMs(process.hrtime.bigint() - t0);
  const totalOk = ok + fok, totalBad = bad + fbad;
  console.log(`  result     ${totalOk} match, ${totalBad} failed, ${skipped} skipped`);
  if (fileKeys.length) console.log(`             ${ok} anchored entries, ${fok} published files`);
  console.log(`  checked in ${ms} ms`);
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
else { console.log('usage: pitwall post|list|verify|verify-all|export [options]'); process.exit(1); }
