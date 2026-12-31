// Run after npm run build with node --test tests/settings.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const code = readFileSync(new URL('../dist/code.js', import.meta.url), 'utf8')
const settings = { format: 'WEBP', compressionLevel: 'light', exportScale: '2x', disableSuffix: true }

function start(clientStorage) {
  const messages = []
  const notices = []
  const figma = {
    clientStorage,
    currentPage: { selection: [] },
    showUI() {},
    on() {},
    notify: text => notices.push(text),
    ui: { resize() {}, postMessage: msg => messages.push(structuredClone(msg)) }
  }
  runInNewContext(code, { figma, __html__: '' })
  return { send: figma.ui.onmessage, messages, notices }
}

test('save only export preferences and load them on the next run', async () => {
  const store = new Map()
  const storage = {
    setAsync: async (key, value) => store.set(key, structuredClone(value)),
    getAsync: async key => store.get(key)
  }
  const first = start(storage)
  assert.equal(store.size, 0)
  await first.send({ type: 'save-settings', settings: { ...settings, elementIds: ['123'] } })
  const next = start(storage)
  await next.send({ type: 'load-settings' })
  assert.deepEqual(next.messages.at(-1), { type: 'settings-loaded', settings })
  assert.equal(store.size, 1)
})

test('switching off waits for an earlier save before deleting it', async () => {
  let finish
  const slow = new Promise(resolve => { finish = resolve })
  const calls = []
  const { send } = start({
    setAsync: async key => {
      await slow
      calls.push(['saved', key])
    },
    deleteAsync: async key => calls.push(['deleted', key])
  })
  const saving = send({ type: 'save-settings', settings })
  const clearing = send({ type: 'save-settings', settings: null })
  finish()
  await Promise.all([saving, clearing])
  assert.deepEqual(calls.map(([action]) => action), ['saved', 'deleted'])
  assert.equal(calls[0][1], calls[1][1])
})

test('a failed save does not block later settings changes', async () => {
  let attempts = 0
  const { send, notices } = start({
    setAsync: async () => {
      if (++attempts === 1) throw new Error('Storage unavailable')
    }
  })
  await send({ type: 'save-settings', settings })
  await send({ type: 'save-settings', settings })
  assert.equal(notices.length, 1)
  assert.equal(attempts, 2)
})
