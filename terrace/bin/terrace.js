#!/usr/bin/env node
'use strict'
const path = require('path')
const os = require('os')
const readline = require('readline')
const Corestore = require('corestore')
const Autobase = require('autobase')
const b4a = require('b4a')

const { topicFromMatchId } = require('../lib/room')
const { open, apply } = require('../lib/base')
const { joinSwarm } = require('../lib/network')

function parseArgs (argv) {
  const args = { name: os.userInfo().username || 'fan' }
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--name') { args.name = argv[++i]; continue }
    if (argv[i] === '--storage') { args.storage = argv[++i]; continue }
    rest.push(argv[i])
  }
  args.matchId = rest[0]
  return args
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  if (!args.matchId) {
    console.error('Usage: terrace <match-id> [--name <display-name>] [--storage <dir>]')
    console.error('Example: terrace ARG-FRA-2026-07-14 --name Alex')
    process.exit(1)
  }

  const storagePath = args.storage || path.join(os.homedir(), '.terrace', args.matchId)
  const store = new Corestore(storagePath)
  await store.ready()

  const topic = topicFromMatchId(args.matchId)

  // We don't know yet whether we're founding this room or joining an
  // existing one — we optimistically found it (bootstrap = null). If a
  // peer we connect to already has a base, our handshake in network.js
  // lets us learn that; for this MVP the first process to run for a given
  // match id on a machine acts as founder for its own local store, and
  // Autobase's own linearization/fast-forward reconciles views as peers
  // connect. See README for the known limitation + hardening path.
  const base = new Autobase(store, null, { open, apply, valueEncoding: 'json' })
  await base.ready()

  const room = { store, base, matchId: args.matchId, topic }
  const swarm = await joinSwarm(room)

  const myWriter = base.local.key.toString('hex')

  console.log(`\n🏟️  Terrace — room "${args.matchId}"`)
  console.log(`   your writer id: ${myWriter.slice(0, 8)}…`)
  console.log('   commands: /r <emoji>  /chat <text>  /predict <home> <away>  /goal <team> <minute>  /full <home> <away>  /board  /quit\n')

  await base.append({ type: 'join', writer: myWriter, name: args.name, ts: Date.now() })

  base.on('update', async () => {
    // Print anything new since the last render — cheap approach for an MVP
    // terminal UI: just re-render the tail of the feed.
    await renderFeed(base)
  })

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: `${args.name}> ` })
  rl.prompt()

  rl.on('line', async (line) => {
    line = line.trim()
    if (!line) { rl.prompt(); return }

    try {
      if (line === '/quit') {
        rl.close()
        return
      }

      if (line === '/board') {
        await printLeaderboard(base)
        rl.prompt()
        return
      }

      if (line.startsWith('/r ')) {
        const emoji = line.slice(3).trim()
        await base.append({ type: 'reaction', writer: myWriter, name: args.name, emoji, ts: Date.now() })
      } else if (line.startsWith('/chat ')) {
        const text = line.slice(6).trim()
        await base.append({ type: 'chat', writer: myWriter, name: args.name, text, ts: Date.now() })
      } else if (line.startsWith('/predict ')) {
        const [home, away] = line.slice(9).trim().split(/\s+/).map(Number)
        if (Number.isNaN(home) || Number.isNaN(away)) throw new Error('usage: /predict <home> <away>')
        await base.append({ type: 'prediction', writer: myWriter, name: args.name, home, away, ts: Date.now() })
        console.log(`   ✅ prediction submitted: ${home}-${away}`)
      } else if (line.startsWith('/goal ')) {
        const [team, minuteStr] = line.slice(6).trim().split(/\s+/)
        await base.append({ type: 'report', kind: 'goal', writer: myWriter, team, minute: Number(minuteStr), ts: Date.now() })
        console.log(`   📣 reported goal for ${team} at ${minuteStr}' — waiting on other peers to confirm`)
      } else if (line.startsWith('/full ')) {
        const [home, away] = line.slice(6).trim().split(/\s+/).map(Number)
        await base.append({ type: 'report', kind: 'fulltime', writer: myWriter, home, away, ts: Date.now() })
        console.log(`   📣 reported full time ${home}-${away} — waiting on other peers to confirm`)
      } else {
        console.log('   unknown command')
      }
    } catch (err) {
      console.log(`   ⚠️  ${err.message}`)
    }

    rl.prompt()
  })

  rl.on('close', async () => {
    await swarm.destroy()
    await base.close()
    process.exit(0)
  })
}

let lastRenderedLength = 0
async function renderFeed (base) {
  const view = base.view
  await view.update()
  const stream = view.createReadStream({ gt: 'event:', lt: 'event;' })
  const all = []
  for await (const { value } of stream) all.push(value)
  const fresh = all.slice(lastRenderedLength)
  lastRenderedLength = all.length
  for (const ev of fresh) {
    if (ev.type === 'reaction') console.log(`\n   ${ev.name} reacted ${ev.emoji}`)
    else if (ev.type === 'chat') console.log(`\n   ${ev.name}: ${ev.text}`)
  }
}

async function printLeaderboard (base) {
  const entry = await base.view.get('leaderboard:final')
  if (!entry) {
    console.log('   no confirmed full-time result yet — leaderboard is provisional until the swarm agrees on a final score')
    const preds = []
    for await (const { value } of base.view.createReadStream({ gt: 'prediction:', lt: 'prediction;' })) preds.push(value)
    for (const p of preds) console.log(`     ${p.name}: ${p.home}-${p.away}`)
    return
  }
  console.log('   🏆 final leaderboard (closest prediction wins):')
  entry.value.forEach((s, i) => console.log(`     ${i + 1}. ${s.name} — predicted ${s.home}-${s.away} (off by ${s.distance})`))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
