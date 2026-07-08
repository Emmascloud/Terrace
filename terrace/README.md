# 🏟️ Terrace

**Your matchday terrace, wherever you are.**

A peer-to-peer match-day room for football fans, built entirely on the
[Pears stack](https://docs.pears.com/reference/#building-blocks)
(Hyperswarm, Autobase, Hyperbee, Corestore). No server. No backend. No
central referee. When the match ends, so does the room — it exists only as
long as fans are swarming it.

Built for the **Tether Developers Cup** (Pears / P2P track).

## What it does

Fans anywhere in the world join a room for a specific match (derived from a
match id like `ARG-FRA-2026-07-14`) and get:

- **A live shared feed** — chat and emoji reactions, merged from every peer
  into one consistent timeline, with no server relaying messages.
- **A prediction game** — everyone predicts the final score. No one's
  prediction is visible as "the" answer; it's just another entry in the
  shared log until full time.
- **Consensus-based match events** — goals and the final score aren't
  declared by a server or an API, they're *reported* by peers, and only
  become **OFFICIAL** once a majority of known peers in the room report the
  same claim. No central referee — the swarm agrees with itself.
- **A leaderboard**, computed identically and independently by every peer
  from the same replicated event log, ranking closest predictions once full
  time is confirmed.

## Why this is a real use of Pears (not a wrapper)

- **Hyperswarm** — the room *is* the swarm. Peers find each other by
  deriving a shared discovery topic from the match id (`sha256("terrace:" +
  matchId)`) — no signaling server, no lobby API.
- **Autobase** — every peer writes to their own local Hypercore (via
  Corestore); Autobase linearizes all peers' writes into one causally
  ordered log. This is what makes the room genuinely multi-writer instead
  of "one host, many viewers."
- **Hyperbee** — each peer derives their own local, queryable view (chat
  history, live reaction counts, prediction tallies, leaderboard) from that
  merged log via Autobase's `open`/`apply` pattern. See
  [`lib/base.js`](lib/base.js).
- **Corestore** — manages each peer's local Hypercore namespace and does
  the actual replication handshake with connected peers.

The consensus mechanic for goals/final-score (majority-of-known-writers
confirms a claim) is the piece we're most proud of — it's a genuinely
P2P answer to "who decides what happened in the match," rather than
bolting a REST endpoint onto a chat room.

## Try it

```bash
npm install

# terminal 1 — found the room
node bin/terrace.js ARG-FRA-2026-07-14 --name Alex

# terminal 2 — join the same room (same match id)
node bin/terrace.js ARG-FRA-2026-07-14 --name Sam
```

Commands inside a room:

```
/r <emoji>              react, e.g. /r ⚽
/chat <text>             send a chat message
/predict <home> <away>   submit or update your score prediction
/goal <team> <minute>    report a goal (needs majority of peers to confirm)
/full <home> <away>      report full time (needs majority to confirm; scores leaderboard)
/board                   show current predictions / final leaderboard
/quit                    leave the room
```

### Verifying the P2P logic without a live network

`test/local-two-peer.js` wires two independent Autobase peers together
directly over a piped duplex stream (the same replication path Hyperswarm
hands to Corestore, just without the DHT in between) and exercises the
full flow: join → chat/reactions → predictions → goal/full-time consensus
→ leaderboard. Run it with:

```bash
npm test
```

This is a useful sanity check in any sandboxed environment that can't reach
the public Hyperswarm DHT, and it's also just a clean way to see the
`open`/`apply` logic in isolation.

## Architecture

```
lib/room.js     — derives the deterministic Hyperswarm topic from a match id
lib/base.js     — Autobase open()/apply(): the event log → Hyperbee view logic
lib/network.js  — Hyperswarm join + handshake for Autobase bootstrap/writer admission
bin/terrace.js  — terminal UI / CLI entry point
test/           — offline two-peer integration test
```

## Known limitations / honest MVP notes

- **Writer admission** currently uses a lightweight newline-JSON handshake
  over the raw connection before handing it to `corestore.replicate()`
  (see `lib/network.js`). It works, but a hardened version should move
  this onto a proper Protomux channel alongside the replication stream
  instead of racing raw bytes on the same socket.
- **Room founding**: the first peer to run a given match id founds the
  Autobase; later peers currently need to have connected to *someone* in
  the room to learn the bootstrap key. A future version could publish the
  bootstrap key on a small deterministic beacon core so peers can
  discover it without a live handshake.
- **Sybil resistance**: majority-of-known-writers consensus is intentionally
  simple for the hackathon. It doesn't yet weight by anything (e.g.
  proof-of-attendance, stake) — someone could spin up many writers to
  force consensus. Good next step, out of scope for the MVP.

## Stack

Pears building blocks used: `hyperswarm`, `autobase`, `hyperbee`,
`corestore`, `hypercore-crypto`, `b4a`. Deployed with the Pear runtime —
no cloud services, no API keys, no central server anywhere in the stack.

## License

MIT — see [LICENSE](LICENSE).
