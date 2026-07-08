'use strict'

async function getSnapshot (base) {
  const view = base.view
  await view.update()

  const events = []
  for await (const { value } of view.createReadStream({ gt: 'event:', lt: 'event;' })) {
    events.push(value)
  }

  const predictions = []
  for await (const { value } of view.createReadStream({ gt: 'prediction:', lt: 'prediction;' })) {
    predictions.push(value)
  }

  const writers = []
  for await (const { key, value } of view.createReadStream({ gt: 'writer:', lt: 'writer;' })) {
    writers.push({ writer: key.slice('writer:'.length), name: value.name })
  }

  const confirmedGoals = []
  for await (const { value } of view.createReadStream({ gt: 'confirmed:goal:', lt: 'confirmed:goal;' })) {
    confirmedGoals.push(value)
  }

  const confirmedFullTime = await view.get('confirmed:fulltime')
  const leaderboard = await view.get('leaderboard:final')

  return {
    events,
    predictions,
    writers,
    confirmedGoals,
    confirmedFullTime: confirmedFullTime ? confirmedFullTime.value : null,
    leaderboard: leaderboard ? leaderboard.value : null
  }
}

module.exports = { getSnapshot }
