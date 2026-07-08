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
  // Default storage is keyed by BOTH match id and display name. Two peers
  // on the same machine (the common case for a local demo) with the same
  // match id but different --name get separate storage directories
  // automatically. RocksDB locks its directory to a single process, so
  // sharing one between two peers fails immediately with a file-lock error.
  const storagePath = storage || path.join(os.homedir(), '.terrace', matchId, name)
  const store = new Corestore(storagePath)
  try {
    await store.ready()
  } catch (err) {
    if (err.message && err.message.includes('could not be locked')) {
      throw new Error(
        `Storage at "${storagePath}" is already open in another process. ` +
        `Two peers can't share the same storage directory — use a different ` +
        `--name (default storage is keyed by name) or pass a distinct --storage <dir>.`
      )
    }
    throw err
  }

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
