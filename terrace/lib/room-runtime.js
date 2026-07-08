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
//
// joinKey (optional): the hex-encoded Autobase key of a room someone else
// already founded. Pass this to join their room instead of founding your
// own. Without it, you found a brand new room and get back `roomKey` to
// share with others.
//
// Why explicit founder/joiner instead of auto-discovery: two peers that
// each try to "discover" whether a room already exists can both time out
// simultaneously and both found their own room — an unavoidable race in a
// leaderless protocol. An explicit, shareable room key sidesteps that
// entirely and is how most real Autobase apps handle this.
async function createRoom ({ matchId, name, storage, joinKey }) {
  const storagePath = storage || path.join(os.homedir(), '.terrace', matchId)
  const store = new Corestore(storagePath)
  await store.ready()

  const topic = topicFromMatchId(matchId)
  const bootstrap = joinKey ? Buffer.from(joinKey, 'hex') : null

  const base = new Autobase(store, bootstrap, { open, apply, valueEncoding: 'json' })
  await base.ready()

  const room = { store, base, matchId, topic }
  const swarm = await joinSwarm(room)

  const myWriter = base.local.key.toString('hex')
  const roomKey = base.key.toString('hex')

  // Founders are writable from the moment their Autobase is created.
  // Joiners are not — they only become writable once an existing writer
  // (reached over the swarm) appends an addWriter entry for them. That
  // can take a moment, so wait for it rather than trying to write first.
  if (!base.writable) {
    await Promise.race([
      new Promise((resolve) => base.once('writable', resolve)),
      new Promise((_, reject) => setTimeout(
        () => reject(new Error(
          'Timed out waiting to be admitted to the room. ' +
          'Make sure the founder is still running and the room key is correct.'
        )),
        20000
      ))
    ])
  }

  await base.append({ type: 'join', writer: myWriter, name, ts: Date.now() })

  return { store, base, swarm, matchId, myWriter, name, roomKey, isFounder: !joinKey }
}

module.exports = { createRoom }
