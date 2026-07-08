'use strict'
const crypto = require('hypercore-crypto')
const b4a = require('b4a')

// Deterministic room topic derived from a human-readable match id,
// e.g. "ARG-FRA-2026-07-14". Anyone who knows the match id can find
// and join the same swarm — no server, no registry, no lookup table.
function topicFromMatchId (matchId) {
  const input = b4a.from(`terrace:${matchId.trim().toLowerCase()}`)
  return crypto.hash(input) // 32-byte topic, used as the Hyperswarm discovery key
}

function matchIdFromArgs (argv) {
  const id = argv[0]
  if (!id) {
    console.error('Usage: terrace <match-id> [--name <display-name>]')
    process.exit(1)
  }
  return id
}

module.exports = { topicFromMatchId, matchIdFromArgs }
