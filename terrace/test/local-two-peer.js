'use strict'
const os = require('os')
const path = require('path')
const fs = require('fs')
const Corestore = require('corestore')
const Autobase = require('autobase')
const { open, apply } = require('../lib/base')

async function main () {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'terrace-a-'))
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'terrace-b-'))

  const storeA = new Corestore(dirA)
  const storeB = new Corestore(dirB)
  await storeA.ready()
  await storeB.ready()

  const baseA = new Autobase(storeA, null, { open, apply, valueEncoding: 'json' })
  await baseA.ready()

  // B bootstraps against A's key, exactly like a peer that received it via
  // the handshake in lib/network.js.
  const baseB = new Autobase(storeB, baseA.key, { open, apply, valueEncoding: 'json' })
  await baseB.ready()

  // Wire the two corestores together directly (no swarm/DHT needed —
  // Hypercore replication just needs a duplex stream).
  const s1 = storeA.replicate(true)
  const s2 = storeB.replicate(false)
  s1.pipe(s2).pipe(s1)

  const writerA = baseA.local.key.toString('hex')
  const writerB = baseB.local.key.toString('hex')

  await baseA.append({ type: 'join', writer: writerA, name: 'Alex', ts: Date.now() })

  // A admits B as a writer.
  await baseA.append({ type: 'addWriter', key: writerB })

  // give replication a moment
  await new Promise((resolve) => setTimeout(resolve, 500))
  await baseB.update()

  await baseB.append({ type: 'join', writer: writerB, name: 'Sam', ts: Date.now() })

  await baseA.append({ type: 'reaction', writer: writerA, name: 'Alex', emoji: '⚽', ts: Date.now() })
  await baseB.append({ type: 'chat', writer: writerB, name: 'Sam', text: 'what a strike!', ts: Date.now() })

  await baseA.append({ type: 'prediction', writer: writerA, name: 'Alex', home: 2, away: 1, ts: Date.now() })
  await baseB.append({ type: 'prediction', writer: writerB, name: 'Sam', home: 1, away: 1, ts: Date.now() })

  await new Promise((resolve) => setTimeout(resolve, 500))
  await baseA.update()
  await baseB.update()

  console.log('--- A view: events ---')
  for await (const { key, value } of baseA.view.createReadStream({ gt: 'event:', lt: 'event;' })) {
    console.log(key, value)
  }

  console.log('--- both peers report full time 2-1 (majority of 2 writers = 2 votes needed) ---')
  await baseA.append({ type: 'report', kind: 'fulltime', writer: writerA, home: 2, away: 1, ts: Date.now() })
  await baseB.append({ type: 'report', kind: 'fulltime', writer: writerB, home: 2, away: 1, ts: Date.now() })

  await new Promise((resolve) => setTimeout(resolve, 500))
  await baseA.update()
  await baseB.update()

  const confirmedA = await baseA.view.get('confirmed:fulltime')
  const confirmedB = await baseB.view.get('confirmed:fulltime')
  console.log('confirmed on A:', confirmedA && confirmedA.value)
  console.log('confirmed on B:', confirmedB && confirmedB.value)

  const leaderboard = await baseA.view.get('leaderboard:final')
  console.log('leaderboard (computed once, seen by A):', leaderboard && leaderboard.value)

  const writerCountA = []
  for await (const { key } of baseA.view.createReadStream({ gt: 'writer:', lt: 'writer;' })) writerCountA.push(key)
  console.log('known writers on A:', writerCountA)

  await baseA.close()
  await baseB.close()

  const ok = confirmedA && confirmedB && leaderboard && leaderboard.value[0].name === 'Alex'
  console.log(ok ? '\n✅ TEST PASSED' : '\n❌ TEST FAILED')
  process.exit(ok ? 0 : 1)
}

main().catch((err) => {
  console.error('TEST ERROR', err)
  process.exit(1)
})
