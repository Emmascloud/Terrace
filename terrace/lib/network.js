'use strict'
const Hyperswarm = require('hyperswarm')
const b4a = require('b4a')

// Reads one newline-delimited JSON handshake message off a raw stream,
// then hands the (untouched, further-along) stream to the caller so it
// can be piped straight into corestore.replicate(). This is how a brand
// new peer learns which Autobase to bootstrap into, and how an existing
// peer learns a newcomer's writer key so it can admit them.
function readHandshakeLine (socket) {
  return new Promise((resolve, reject) => {
    let buf = b4a.alloc(0)
    const onData = (chunk) => {
      buf = b4a.concat([buf, chunk])
      const nl = buf.indexOf(10) // '\n'
      if (nl === -1) return
      socket.off('data', onData)
      socket.off('error', onError)
      const line = b4a.toString(buf.subarray(0, nl))
      const rest = buf.subarray(nl + 1)
      if (rest.length) socket.unshift(rest)
      try {
        resolve(JSON.parse(line))
      } catch (err) {
        reject(err)
      }
    }
    const onError = (err) => {
      socket.off('data', onData)
      reject(err)
    }
    socket.on('data', onData)
    socket.once('error', onError)
  })
}

function writeHandshakeLine (socket, obj) {
  socket.write(JSON.stringify(obj) + '\n')
}

// room: { store, base, matchId, topic, isFounder, onWriterAdded }
async function joinSwarm (room) {
  const swarm = new Hyperswarm()
  swarm.join(room.topic, { server: true, client: true })

  swarm.on('connection', async (socket, peerInfo) => {
    try {
      const localKeyHex = room.base.local.key.toString('hex')

      // Tell the peer our current bootstrap key (if we have one) and our
      // writer key, so whichever side already has the Autobase can admit
      // the other.
      writeHandshakeLine(socket, {
        baseKey: room.base.key ? room.base.key.toString('hex') : null,
        writerKey: localKeyHex,
        writable: room.base.writable
      })

      const remote = await readHandshakeLine(socket)

      // If we're already writable (we created the room, or were already
      // admitted) and the remote sent us their writer key, admit them.
      if (room.base.writable && remote.writerKey) {
        try {
          await room.base.append({ type: 'addWriter', key: remote.writerKey })
        } catch (err) {
          // already a writer, or a race with another admitter — harmless
        }
      }

      // Hand the (now slightly-consumed) socket to Corestore for the
      // actual Hypercore/Autobase replication traffic.
      room.store.replicate(socket)
    } catch (err) {
      console.error('[terrace] handshake failed with a peer:', err.message)
    }
  })

  return swarm
}

module.exports = { joinSwarm }
