// End-to-end check of voice messages in this Cinny fork.
//
// Needs, all on this machine:
//   - a Synapse at http://localhost:8008 with users alice / pass-alice-123 and bob / pass-bob-123
//   - the Voice Text Node server (github.com/jhlusko/voicetext, server/) on :8090, started with
//       ALLOWED_MATRIX_USERS='@alice:localhost @bob:localhost'
//       MATRIX_FEDERATION_OVERRIDES='localhost=http://127.0.0.1:8008'
//       TRANSCRIBE_FAKE="$(cat tests/voice/whisper-fake.json)"   (fixed Whisper answer)
//   - this app: VITE_VOICE_BASE=http://localhost:8090 npm start   (Vite on :8080)
//   - Playwright with Chromium (not a dependency of this repo)
// Run: node tests/voice/voice.e2e.cjs            E2EE=1 for an encrypted room.
//
// A fake microphone (a tone from a WAV file) stands in for the phone, so the words come from
// TRANSCRIBE_FAKE. Checks: record → transcribe → editable text → upload → send; the other user sees
// tappable sentences; a tapped sentence stops at its end; Remove deletes the upload.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HS = process.env.MATRIX_TEST_HS || 'http://localhost:8008';
const APP = process.env.APP_URL || 'http://localhost:8080';
const E2EE = Boolean(process.env.E2EE);
// DEVICE='Pixel 7' (any Playwright device name) runs the sender on a phone-sized screen.
const DEVICE = process.env.DEVICE ? devices[process.env.DEVICE] : {};
const SHOTS = process.env.SHOTS; // folder for screenshots, optional
const shot = (page, name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

function wav(amp = 8000, seconds = 8, rate = 16000) {
  const n = seconds * rate;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1)
    b.writeInt16LE(Math.round(amp * Math.sin((2 * Math.PI * 200 * i) / rate)), 44 + i * 2);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voice-e2e-')), 'tone.wav');
  fs.writeFileSync(file, b);
  return file;
}

async function api(p, token, body, method = 'POST') {
  const r = await fetch(HS + p, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${p} ${JSON.stringify(j)}`);
  return j;
}
const login = (user, password) =>
  api('/_matrix/client/v3/login', null, {
    type: 'm.login.password',
    identifier: { type: 'm.id.user', user },
    password,
  });

async function uiLogin(page, user, password) {
  await page.goto(`${APP}/login/${encodeURIComponent(HS)}`);
  await page.locator('input[name=usernameInput]').fill(user);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
}

async function record(page, seconds) {
  const mic = page.locator('[data-voice-mic]');
  await mic.waitFor({ timeout: 30000 });
  await mic.click();
  await page.waitForTimeout(seconds * 1000);
  await mic.click();
  await page
    .locator('[data-voice-status]', { hasText: 'Voice attached' })
    .waitFor({ timeout: 20000 });
}

(async () => {
  const alice = await login('alice', 'pass-alice-123');
  const bob = await login('bob', 'pass-bob-123');
  const { room_id: roomId } = await api('/_matrix/client/v3/createRoom', alice.access_token, {
    name: `Voice e2e ${Date.now()}`,
    invite: ['@bob:localhost'],
    preset: 'private_chat',
    ...(E2EE
      ? {
          initial_state: [
            {
              type: 'm.room.encryption',
              state_key: '',
              content: { algorithm: 'm.megolm.v1.aes-sha2' },
            },
          ],
        }
      : {}),
  });
  await api(`/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, bob.access_token, {});

  const browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav()}`,
    ],
  });
  try {
    const ctxA = await browser.newContext({ ...DEVICE, permissions: ['microphone'] });
    const ctxB = await browser.newContext();
    await ctxB.addInitScript(() => {
      const orig = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function play() {
        window.lastAudio = this;
        return orig.call(this);
      };
    });
    const A = await ctxA.newPage();
    const B = await ctxB.newPage();
    const deletes = [];
    A.on('request', (r) => r.method() === 'DELETE' && deletes.push(r.url()));
    await uiLogin(A, 'alice', 'pass-alice-123');
    await uiLogin(B, 'bob', 'pass-bob-123');
    const roomUrl = `${APP}/home/${encodeURIComponent(roomId)}/`;
    await A.goto(roomUrl);
    await B.goto(roomUrl);
    const composer = A.locator('[data-slate-editor]');

    await A.locator('[data-voice-mic]').waitFor({ timeout: 30000 });
    const widthBefore = (await composer.boundingBox()).width;

    // 1. Record, then remove: the text stays, the upload is deleted.
    await record(A, 2);
    await A.locator('[data-voice-remove]').click();
    await A.waitForTimeout(1500);
    assert.equal(await A.locator('[data-voice-status]').count(), 0, 'chip gone after Remove');
    assert.equal(deletes.length, 1, 'Remove deletes the uploaded recording');
    // Clear the text. The editor picks Control or Meta from the user agent (an iPhone UA wants Meta).
    for (let i = 0; i < 40 && (await composer.innerText()).trim(); i += 1) {
      await composer.press('End');
      await composer.press('Backspace');
    }

    // 2. Record and send.
    await record(A, 3);
    await shot(A, 'sender-attached');
    const widthAfter = (await composer.boundingBox()).width;
    assert.ok(
      widthAfter >= widthBefore - 2,
      `the voice status does not narrow the text box (${widthBefore} → ${widthAfter} px)`
    );
    assert.equal((await composer.innerText()).trim(), 'Hello there. See you soon.');
    assert.match(await A.locator('[data-voice-status]').innerText(), /Voice attached · 3 s/);
    await composer.press('Enter');
    await A.waitForTimeout(1500);
    assert.equal(await A.locator('[data-voice-status]').count(), 0, 'chip cleared after send');

    const { chunk } = await api(
      `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages?dir=b&limit=5`,
      alice.access_token,
      null,
      'GET'
    );
    const ev = chunk.find((e) => e.type === 'm.room.message' || e.type === 'm.room.encrypted');
    if (E2EE) {
      assert.equal(
        ev.type,
        'm.room.encrypted',
        'the link and its key travel inside the encrypted event'
      );
    } else {
      assert.match(
        ev.content.body,
        /^Hello there\. See you soon\.\n🔊 Hear original · 3 s: http:\/\/localhost:8090\/a\/[\w-]{22}#k=[\w-]{43}$/
      );
    }

    // 3. Bob sees sentences; tapping the second plays only it (1.3–2.4 s, plus 0.15 s padding).
    const seg = B.locator('[data-voice-id] button.vt-seg');
    await seg.first().waitFor({ timeout: 30000 });
    assert.deepEqual(
      (await seg.allInnerTexts()).map((t) => t.trim()),
      ['Hello there.', 'See you soon.']
    );
    await seg.nth(1).click();
    await B.waitForTimeout(3000);
    const { t, paused } = await B.evaluate(() => ({
      t: window.lastAudio.currentTime,
      paused: window.lastAudio.paused,
    }));
    assert.ok(paused && t > 2.3 && t < 2.8, `stopped at the sentence end (at ${t.toFixed(2)} s)`);
    console.log(`ok: voice e2e passed${E2EE ? ' (encrypted room)' : ''}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
