#!/usr/bin/env node
'use strict'
// Run this INSIDE the environment you're testing from (e.g. a Codespace),
// not in a sandbox with restricted egress. It tells you, in under 10
// seconds, whether the DHT is reachable at all — which is the difference
// between "peers just haven't found each other yet" and "this network
// blocks P2P outright."
const DHT = require('hyperdht')

async function main () {
  console.log('Bootstrapping into the HyperDHT...')
  const node = new DHT()

  const timeout = setTimeout(() => {
    console.log('\n❌ Timed out after 10s waiting for the DHT to become ready.')
    console.log('   This strongly suggests outbound UDP is blocked in this environment.')
    console.log('   Hyperswarm/Autobase P2P sync will not work here as-is.')
    process.exit(1)
  }, 10000)

  try {
    await node.ready()
    clearTimeout(timeout)
    console.log('✅ DHT is reachable — this environment can do real P2P networking.')
    console.log('   If two peers still aren\'t finding each other, the issue is')
    console.log('   elsewhere (e.g. topic mismatch, timing) rather than UDP being blocked.')
    await node.destroy()
    process.exit(0)
  } catch (err) {
    clearTimeout(timeout)
    console.log('❌ DHT setup failed:', err.message)
    process.exit(1)
  }
}

main()
