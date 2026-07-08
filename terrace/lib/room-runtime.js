'use strict'
const path = require('path')
const os = require('os')
const Corestore = require('corestore')
const Autobase = require('autobase')

const { topicFromMatchId } = require('./room')
const { open, apply } = require('./base')
const { joinSwarm } = require('./network')

// Creates (or rejoins) a match room: Corestore + Autobase + Hyperswarm.
// Both bin/terrace.js (terminal UI) and bin/terrace-web.js (browser UI)
// call this — the P2P logic is identical either way, only the interface
// on top of it differs.
async function createRoom ({ matchId, name, storage }) {
  const storagePath = storage || path.join(os.homedir(), '.terrace', matchId)
  const store = new Corestore(storagePath)
  await store.ready()

  const topic = topicFromMatchId(matchId)

  const base = new Autobase(store, null, { open, apply, valueEncoding: 'json' })
  await base.ready()

  const room = { store, base, matchId, topic }
  const swarm = await joinSwarm(room)

  const myWriter = base.local.key.toString('hex')

  await base.append({ type: 'join', writer: myWriter, name, ts: Date.now() })

  return { store, base, swarm, matchId, myWriter, name }
}

module.exports = { createRoom }
