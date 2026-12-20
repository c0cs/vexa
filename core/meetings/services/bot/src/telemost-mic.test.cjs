const {test} = require('node:test');
const assert = require('node:assert/strict');
const {setTelemostMic} = require('./telemost-mic.ts');
function frame(initial, transition = true) {
  let state = initial, clicks = 0;
  return {
    locator(selector) {
      const expected = selector.includes('turn-off') ? 'on' : 'off';
      return { async count() { return state === expected ? 1 : 0; }, first() { return this; },
        async isVisible() { return state === expected; }, async isEnabled() { return true; },
        async click() { clicks++; if (transition) state = state === 'on' ? 'off' : 'on'; } };
    }, get state() {return state;}, get clicks() {return clicks;}
  };
}
test('enforces mic state idempotently and verifies transition', async () => {
  const f = frame('off');
  assert.equal(await setTelemostMic(f, false), true); assert.equal(f.clicks, 0);
  assert.equal(await setTelemostMic(f, true), true); assert.equal(f.state, 'on');
  assert.equal(await setTelemostMic(f, true), true); assert.equal(f.clicks, 1);
  assert.equal(await setTelemostMic(f, false), true); assert.equal(f.state, 'off');
});
test('unknown and unchanged states fail closed', async () => {
  const unknown = frame('unknown'); assert.equal(await setTelemostMic(unknown, true), false); assert.equal(unknown.clicks, 0);
  const stuck = frame('off', false); assert.equal(await setTelemostMic(stuck, true), false);
});
test('real iframe controls only its own microphone', {timeout: 15000}, async () => {
  const {chromium} = require('playwright');
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH, args:['--no-sandbox']});
  try {
    const page = await browser.newPage();
    await page.setContent('<button data-testid="turn-on-mic-button">other</button><iframe name="call"></iframe>');
    const f = page.frame({name:'call'});
    await f.setContent('<button data-testid="turn-on-mic-button">mic</button><script>document.querySelector("button").onclick = e => { const b=e.currentTarget; b.dataset.testid = b.dataset.testid === "turn-on-mic-button" ? "turn-off-mic-button" : "turn-on-mic-button"; }</script>');
    assert.equal(await setTelemostMic(f, true), true);
    assert.equal(await f.locator('[data-testid="turn-off-mic-button"]').count(), 1);
    assert.equal(await page.locator('[data-testid="turn-on-mic-button"]').count(), 1);
    assert.equal(await setTelemostMic(f, false), true);
  } finally { await browser.close(); }
});
