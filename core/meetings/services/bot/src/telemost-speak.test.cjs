const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createTelemostSpeakController} = require('./telemost-speak.ts');
const deferred = () => { let resolve; const promise = new Promise(r => resolve=r); return {promise,resolve}; };
const tick = () => new Promise(r => setImmediate(r));

test('stop while mic opens never starts playback and closes mic afterward', async () => {
  const open = deferred(), calls = [];
  const mic = async on => { calls.push(`mic:${on}`); if (on) await open.promise; return true; };
  const tts = {speak:async () => calls.push('speak'), stop:() => calls.push('stop')};
  const ctl = createTelemostSpeakController(mic, tts);
  const speech = ctl.speak('synthetic'); await tick();
  const stopping = ctl.stop(); open.resolve();
  await Promise.all([speech,stopping]);
  assert.equal(calls.includes('speak'), false);
  assert.equal(calls.at(-1), 'mic:false');
});

test('old speech cleanup cannot stop or mute a newer utterance', async () => {
  const pending = [], calls = [];
  const mic = async on => { calls.push(`mic:${on}`); return true; };
  const tts = {speak:async text => { calls.push(`speak:${text}`); const d=deferred(); pending.push(d); await d.promise; }, stop:() => { calls.push('stop'); if (pending.length) pending.at(-1).resolve(); }};
  const ctl = createTelemostSpeakController(mic, tts);
  const first = ctl.speak('first'); await tick();
  const second = ctl.speak('second'); await tick(); await tick();
  assert.ok(calls.includes('speak:second'));
  const sinceNew = calls.slice(calls.indexOf('speak:second') + 1);
  assert.equal(sinceNew.includes('stop'), false);
  assert.equal(sinceNew.includes('mic:false'), false);
  pending.at(-1).resolve(); await Promise.all([first,second]);
  assert.equal(calls.at(-1), 'mic:false');
});

test('a failed mic verification prevents synthesis', async () => {
  const calls = [];
  const ctl = createTelemostSpeakController(async on => { calls.push(`mic:${on}`); return !on; }, {speak:async () => calls.push('speak'),stop:() => calls.push('stop')});
  await ctl.speak('synthetic');
  assert.equal(calls.includes('speak'), false);
  assert.equal(calls.at(-1), 'mic:false');
});

test('unknown initial mute state prevents opening the mic', async () => {
  const calls = [];
  const ctl = createTelemostSpeakController(async on => { calls.push(`mic:${on}`); return false; }, {speak:async () => calls.push('speak'),stop:() => calls.push('stop')});
  await ctl.speak('synthetic');
  assert.equal(calls.includes('mic:true'), false);
  assert.equal(calls.includes('speak'), false);
});

test('replacement waits for in-flight mic transition and leaves new speech active', async () => {
  const opened = deferred(), playing = deferred(), calls = [];
  let firstOpen = true;
  const ctl = createTelemostSpeakController(async on => {
    calls.push(`mic:${on}`);
    if (on && firstOpen) { firstOpen = false; await opened.promise; }
    return true;
  }, {speak:async text => {calls.push(`speak:${text}`); await playing.promise;}, stop:() => calls.push('stop')});
  const first = ctl.speak('first'); await tick();
  const second = ctl.speak('second'); opened.resolve();
  await tick(); await tick();
  assert.equal(calls.includes('speak:first'), false);
  assert.ok(calls.includes('speak:second'));
  assert.equal(calls.at(-1), 'speak:second');
  playing.resolve(); await Promise.all([first,second]);
  assert.equal(calls.at(-1), 'mic:false');
});
