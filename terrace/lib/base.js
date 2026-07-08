'use strict'
const Autobase = require('autobase')
const Hyperbee = require('hyperbee')
const b4a = require('b4a')

function pad (n, len) { return String(n).padStart(len, '0') }

// Builds the shared, derived view every peer computes locally from the
// same linearized event log. No peer's copy is authoritative over another's
// — they all converge on the same Hyperbee content because `apply` is a
// pure function of (nodes, view).
function open (store) {
  return new Hyperbee(store.get('view'), {
    keyEncoding: 'utf-8',
    valueEncoding: 'json'
  })
}

async function apply (nodes, view, host) {
  for (const node of nodes) {
    const value = node.value

    if (value.type === 'addWriter') {
      await host.addWriter(b4a.from(value.key, 'hex'), { indexer: true })
      continue
    }

    if (value.type === 'join') {
      await view.put(`writer:${value.writer}`, { name: value.name, joinedAt: value.ts })
      continue
    }

    if (value.type === 'chat' || value.type === 'reaction') {
      const key = `event:${pad(value.ts, 14)}:${value.writer.slice(0, 8)}`
      await view.put(key, value)
      continue
    }

    if (value.type === 'prediction') {
      // Latest prediction per writer overwrites their previous one.
      await view.put(`prediction:${value.writer}`, {
        name: value.name,
        home: value.home,
        away: value.away,
        ts: value.ts
      })
      continue
    }

    if (value.type === 'report') {
      // Peer-sourced claim about something that happened in the match
      // (a goal, or full time with a final score). No single peer's report
      // is trusted alone — it only becomes OFFICIAL once a majority of
      // known writers have made the same claim. This is the "no central
      // referee" mechanic: consensus emerges from the swarm itself.
      const claimKey = value.kind === 'goal'
        ? `goal:${value.minute}:${value.team}`
        : `fulltime:${value.home}-${value.away}`

      const voteKey = `vote:${claimKey}:${value.writer}`
      const already = await view.get(voteKey)
      if (already) continue // one vote per writer per claim
      await view.put(voteKey, true)

      const countKey = `votecount:${claimKey}`
      const countEntry = await view.get(countKey)
      const count = (countEntry ? countEntry.value : 0) + 1
      await view.put(countKey, count)

      const totalWriters = await countWriters(view)
      const majority = Math.floor(totalWriters / 2) + 1

      if (count >= majority) {
        const confirmedKey = value.kind === 'goal'
          ? `confirmed:goal:${value.minute}:${value.team}`
          : `confirmed:fulltime`

        const alreadyConfirmed = await view.get(confirmedKey)
        if (!alreadyConfirmed) {
          await view.put(confirmedKey, {
            kind: value.kind,
            team: value.team,
            minute: value.minute,
            home: value.home,
            away: value.away,
            confirmedAt: value.ts
          })

          if (value.kind === 'fulltime') {
            await computeLeaderboard(view, value.home, value.away)
          }
        }
      }
      continue
    }
  }
}

async function countWriters (view) {
  let n = 0
  for await (const _ of view.createReadStream({ gt: 'writer:', lt: 'writer;' })) n++
  return n
}

async function computeLeaderboard (view, finalHome, finalAway) {
  const standings = []
  for await (const { key, value } of view.createReadStream({ gt: 'prediction:', lt: 'prediction;' })) {
    const distance = Math.abs(value.home - finalHome) + Math.abs(value.away - finalAway)
    standings.push({ name: value.name, home: value.home, away: value.away, distance })
  }
  standings.sort((a, b) => a.distance - b.distance)
  await view.put('leaderboard:final', standings)
}

module.exports = { open, apply }
