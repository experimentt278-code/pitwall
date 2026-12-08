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

async function verify(args) {
  const conn = new Connection(RPC, 'confirmed');
  const tx = await conn.getTransaction(args.sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  if (!tx) { console.log('transaction not found'); process.exit(1); }
  const raw = tx.transaction.message.compiledInstructions[0]?.data;
  const entry = JSON.parse(Buffer.from(raw).toString('utf8'));
  console.log(`on chain entry`);
  console.log(`  title      ${entry.title}`);
  console.log(`  sha256     ${entry.sha256}`);
  console.log(`  posted     ${entry.ts}`);
  if (args.file) {
    const local = sha256(fs.readFileSync(args.file));
    console.log(`  local file ${args.file}`);
    console.log(`  local hash ${local}`);
    console.log(`  MATCH      ${local === entry.sha256 ? 'yes - file is the one that was anchored' : 'NO - file differs from the anchored hash'}`);
  }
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
else if (cmd === 'export') await exportJson(args);
else { console.log('usage: pitwall post|list|verify [options]'); process.exit(1); }
