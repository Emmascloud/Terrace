#!/usr/bin/env node
'use strict'
const http = require('http')
const fs = require('fs')
const path = require('path')
const os = require('os')

const { createRoom } = require('../lib/room-runtime')
const { getSnapshot } = require('../lib/query')

function parseArgs (argv) {
  const args = { name: os.userInfo().username || 'fan', port: 3000 }
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--name') { args.name = argv[++i]; continue }
    if (argv[i] === '--storage') { args.storage = argv[++i]; continue }
    if (argv[i] === '--port') { args.port = Number(argv[++i]); continue }
    if (argv[i] === '--join') { args.joinKey = argv[++i]; continue }
    rest.push(argv[i])
  }
  args.matchId = rest[0]
  return args
}

function send (res, status, body, contentType) {
  res.writeHead(status, { 'content-type': contentType || 'application/json' })
  if (typeof body === 'string' || Buffer.isBuffer(body)) {
    res.end(body)
  } else {
    res.end(JSON.stringify(body))
  }
}

function readJsonBody (req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => { data += chunk })
    req.on('end', () => {
      if (!data) return resolve({})
      try { resolve(JSON.parse(data)) } catch (err) { reject(err) }
    })
    req.on('error', reject)
  })
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  if (!args.matchId) {
    console.error('Usage: terrace-web <match-id> [--name <display-name>] [--port <port>] [--storage <dir>] [--join <room-key>]')
    process.exit(1)
  }

  const { base, myWriter, matchId, roomKey, isFounder } = await createRoom({
    matchId: args.matchId,
    name: args.name,
    storage: args.storage,
    joinKey: args.joinKey
  })

  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'))

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')

      if (req.method === 'GET' && url.pathname === '/') {
        return send(res, 200, indexHtml, 'text/html')
      }

      if (req.method === 'GET' && url.pathname === '/api/state') {
        const snapshot = await getSnapshot(base)
        return send(res, 200, { matchId, myWriter, name: args.name, roomKey, isFounder, ...snapshot })
      }

      if (req.method === 'POST' && url.pathname === '/api/action') {
        const body = await readJsonBody(req)
        const ts = Date.now()

        if (body.type === 'reaction') {
          await base.append({ type: 'reaction', writer: myWriter, name: args.name, emoji: body.emoji, ts })
        } else if (body.type === 'chat') {
          await base.append({ type: 'chat', writer: myWriter, name: args.name, text: body.text, ts })
        } else if (body.type === 'prediction') {
          await base.append({ type: 'prediction', writer: myWriter, name: args.name, home: Number(body.home), away: Number(body.away), ts })
        } else if (body.type === 'goal') {
          await base.append({ type: 'report', kind: 'goal', writer: myWriter, team: body.team, minute: Number(body.minute), ts })
        } else if (body.type === 'fulltime') {
          await base.append({ type: 'report', kind: 'fulltime', writer: myWriter, home: Number(body.home), away: Number(body.away), ts })
        } else {
          return send(res, 400, { error: 'unknown action type' })
        }

        return send(res, 200, { ok: true })
      }

      send(res, 404, { error: 'not found' })
    } catch (err) {
      console.error(err)
      send(res, 500, { error: err.message })
    }
  })

  server.listen(args.port, () => {
    console.log(`\n🏟️  Terrace web — room "${matchId}"`)
    console.log(`   listening on http://localhost:${args.port}`)
    console.log('   (in Codespaces: open the "Ports" tab and make this port Public, then click it)')
    if (isFounder) {
      console.log(`\n   you founded this room. Room key (share this so others can join):`)
      console.log(`   ${roomKey}`)
      console.log(`   others join with: node bin/terrace-web.js ${matchId} --name <name> --port <port> --join ${roomKey}\n`)
    } else {
      console.log(`   joined room key: ${roomKey.slice(0, 8)}…\n`)
    }
  })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
