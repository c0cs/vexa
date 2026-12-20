const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {createTtsPlayback} = require('./tts-playback.ts');

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vexa-tts-test-'));
  const events = path.join(dir, 'events');
  fs.writeFileSync(path.join(dir, 'pactl'), '#!/bin/sh\necho "pactl $*" >> "$TTS_TEST_EVENTS"\n', {mode:0o755});
  fs.writeFileSync(path.join(dir, 'paplay'), '#!/bin/sh\necho paplay >> "$TTS_TEST_EVENTS"\ncat >/dev/null\n', {mode:0o755});
  const old = {PATH:process.env.PATH, TTS_SERVICE_URL:process.env.TTS_SERVICE_URL, TTS_TEST_EVENTS:process.env.TTS_TEST_EVENTS};
  process.env.PATH = `${dir}:${old.PATH}`; process.env.TTS_TEST_EVENTS = events;
  const pending = [];
  const server = http.createServer((req,res) => { req.resume(); req.on('end', () => pending.push(res)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.TTS_SERVICE_URL = `http://127.0.0.1:${server.address().port}`;
  const wait = async (predicate) => { for (let i=0; i<100; i++) { if (predicate()) return; await delay(10); } throw Error('timed out waiting for fixture'); };
  const read = () => fs.existsSync(events) ? fs.readFileSync(events,'utf8').trim().split('\n') : [];
  return {pending, wait, read, async close() { server.closeAllConnections(); await new Promise(r=>server.close(r)); for (const [k,v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k]=v; }};
}

test('stop prevents delayed response from reopening mic or starting playback', async () => {
  const f = await setup();
  try {
    const tts = createTtsPlayback();
    const playing = tts.speak('synthetic');
    await f.wait(() => f.pending.length === 1);
    tts.stop();
    f.pending[0].writeHead(200); f.pending[0].end(Buffer.alloc(1024));
    await playing; await delay(150);
    assert.equal(f.read().some(x => x.endsWith(' 0')), false, 'must not unmute after stop');
    assert.equal(f.read().includes('paplay'), false, 'must not start playback after stop');
  } finally { await f.close(); }
});

test('replacing a pending utterance does not cancel the newer utterance', async () => {
  const f = await setup();
  try {
    const tts = createTtsPlayback();
    const first = tts.speak('first synthetic'); await f.wait(() => f.pending.length === 1);
    const second = tts.speak('second synthetic'); await f.wait(() => f.pending.length === 2);
    f.pending[1].writeHead(200); f.pending[1].write(Buffer.alloc(1024));
    await f.wait(() => f.read().includes('paplay'));
    f.pending[0].writeHead(200); f.pending[0].end(Buffer.alloc(1024));
    await delay(150);
    const events = f.read();
    assert.equal(events.filter(x => x === 'paplay').length, 1, 'stale response must not start playback');
    assert.notEqual(events.at(-1), 'pactl set-source-mute virtual_mic 1', 'stale response must not mute the active utterance');
    f.pending[1].end(); await Promise.all([first, second]);
  } finally { await f.close(); }
});

test('old player exit cannot mute a newer playing utterance', async () => {
  const f = await setup();
  const tts = createTtsPlayback();
  try {
    const first = tts.speak('first synthetic'); await f.wait(() => f.pending.length === 1);
    f.pending[0].writeHead(200); f.pending[0].write(Buffer.alloc(1024));
    await f.wait(() => f.read().filter(x => x === 'paplay').length === 1);
    const second = tts.speak('second synthetic'); await f.wait(() => f.pending.length === 2);
    f.pending[1].writeHead(200); f.pending[1].write(Buffer.alloc(1024));
    await f.wait(() => f.read().filter(x => x === 'paplay').length === 2);
    await delay(150);
    assert.equal(f.read().at(-1), 'paplay', 'old player exit must not mute the new player');
    f.pending[1].end(); await Promise.all([first, second]);
  } finally { tts.stop(); await f.close(); }
});

test('stop interrupts active playback and leaves the source muted', async () => {
  const f = await setup();
  const tts = createTtsPlayback();
  try {
    const playing = tts.speak('synthetic'); await f.wait(() => f.pending.length === 1);
    f.pending[0].writeHead(200); f.pending[0].write(Buffer.alloc(1024));
    await f.wait(() => f.read().includes('paplay'));
    tts.stop(); await playing; await delay(100);
    assert.equal(f.read().at(-1), 'pactl set-source-mute virtual_mic 1');
  } finally { tts.stop(); await f.close(); }
});
