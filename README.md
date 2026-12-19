# Pitwall

A build log you cannot fake. Each entry is a Solana transaction whose payload carries a SHA-256 of the real artifact (a source file, a screenshot, a diff), so anyone can check that the work behind the log actually happened.

Built for Superteam Vietnam's Build Station Winter Challenge, in public, one small step at a time.

## Why

Build-in-public logs are easy to write and impossible to check. Pitwall anchors each update to a chain, then verifies it: hash the file you have, compare it with the hash in the transaction. If they match, the entry is what it claims to be.

## Usage

```bash
npm install
export PITWALL_RPC=http://127.0.0.1:8899        # or a devnet RPC
pitwall post --title "Day 1 - first entry" --file pitwall.mjs
pitwall list
pitwall verify --sig <signature> --file pitwall.mjs
pitwall export --out docs/entries.json
```

## Checking someone else's work

Three ways to verify, none of which needs a running validator:

```bash
pitwall verify --sig <signature> --file <path>              # read the entry back from the chain
pitwall verify --entry entries.json --index 0 --file <path> # read it from the exported log
pitwall verify --hash <sha256> --file <path>                # compare against a hash printed anywhere
pitwall verify-all                                          # every entry, at the commit it hashed
# or in a browser, with no install: docs/verify.html, button "Check all entries"
```

The check is a SHA-256 of the file against the anchored hash. Change one byte and it stops matching.

## Status (day 9)

- `post`, `list`, `verify`, `export` work.
- Runs against a local Solana validator for now: the devnet RPC faucet returns 410 Gone, the official faucet is rate limited and asks agents to stay away, and the proof-of-work alternative does not build on this machine.
- `docs/` is a static page showing the exported entries: https://experimentt278-code.github.io/pitwall/ It is a snapshot of a local validator run, and its footer says so. Nothing on it is devnet.
- Next: get real devnet SOL, point the CLI at devnet, and have the page read the chain directly instead of a snapshot.

## License

MIT
