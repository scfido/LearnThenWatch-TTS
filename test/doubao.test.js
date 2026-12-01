import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createSynthesis } from '../src/models/doubao.js';
import { createUsageTracker } from '../src/usage.js';

const apiKey = 'local-test-api-key';
const mp3 = await readFile(new URL('../test-audio/qwen-audio-3.1-tts-next/1-01-en-us.mp3', import.meta.url));
const ready = { event: 'ready', session_id: 'mock-session' };
const final = { event: 'final', is_final: true, reason: 'TTS_STREAM_FINAL_REASON_CLOSED' };
const audio = (bytes) => ({ event: 'audio', audio: bytes.toString('base64') });

function jsonlResponse(events) {
  const bytes = Buffer.from(events.map((event) => JSON.stringify(event)).join('\r\n'));
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 21));
      controller.enqueue(bytes.subarray(21, 27));
      controller.enqueue(bytes.subarray(27));
      controller.close();
    },
  }));
}

test('sends the v3 request and reassembles split JSONL and MP3 chunks', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => jsonlResponse([
    ready, audio(mp3.subarray(0, 31)), { event: 'alignment', text: '示例' }, audio(mp3.subarray(31)), final,
  ]));
  const usage = createUsageTracker();
  const speak = await createSynthesis({ voices: { 'en-gb': 'account/voice +1' }, usage }, () => ({
    DOUBAO_API_KEY: apiKey, DOUBAO_VOICE_EN_US: 'us-voice',
  }));
  assert.deepEqual(await speak('Apple.', { accent: 'en-gb', speed: 0.95 }), mp3);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://voice.cn-beijing.volces.com/api/v3/text-to-speech/account%2Fvoice%20%2B1/streaming');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers['X-Api-Key'], apiKey);
  assert.match(options.headers['X-Request-Id'], /^[a-f0-9-]{36}$/);
  assert.deepEqual(JSON.parse(options.body), {
    text: 'Apple.', model_id: 'doubao-seed-tts-3.0', language_code: 'en-GB',
    output_format: { format: 'mp3', sample_rate: 24_000, bit_rate: 64_000 },
    voice_settings: { speed: 0.95 }, enable_subtitle: false,
  });

  assert.deepEqual(await speak('你好，Tom!'), mp3);
  assert.match(usage.summary(), /请求 2 次（合成成功 2 次） · 预计计费字符 15$/);
  const [usUrl, usOptions] = fetch.mock.calls[1].arguments;
  assert.ok(usUrl.endsWith('/us-voice/streaming'));
  assert.equal(JSON.parse(usOptions.body).language_code, 'en');
});

test('reports HTTP and stream errors without exposing the API key', async (t) => {
  const errorEvent = { event: 'error', error: { code: 'BadKey', message: apiKey, request_id: 'provider-id' } };
  const responses = [Response.json(errorEvent, { status: 401 }), jsonlResponse([ready, errorEvent])];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const usage = createUsageTracker();
  const speak = await createSynthesis({ voices: {}, usage }, () => ({ DOUBAO_API_KEY: apiKey }));
  for (const pattern of [/HTTP 401.*BadKey/, /BadKey.*provider-id/]) {
    await assert.rejects(speak('Apple.'), (error) => {
      assert.match(error.message, pattern);
      assert.doesNotMatch(error.message, new RegExp(apiKey));
      return true;
    });
  }
  assert.match(usage.summary(), /请求 2 次（合成成功 0 次）$/);
});

test('rejects incomplete streams, invalid data and missing configuration', async (t) => {
  const responses = [
    jsonlResponse([ready, audio(mp3)]),
    jsonlResponse([ready, final]),
    jsonlResponse([ready, { event: 'audio', audio: 'bad!' }, final]),
    jsonlResponse([ready, audio(mp3), { ...final, reason: 'OTHER' }]),
    new Response('{"event":'),
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const speak = await createSynthesis({ voices: {} }, () => ({ DOUBAO_API_KEY: apiKey }));
  for (const pattern of [/提前结束/, /空或不是有效的 MP3/, /Base64/, /未正常结束/, /无效的 JSONL/]) {
    await assert.rejects(speak('Apple.'), pattern);
  }

  const noKey = await createSynthesis({ voices: {} }, () => ({}));
  await assert.rejects(noKey('Apple.'), /DOUBAO_API_KEY/);
  await assert.rejects(noKey('Apple.', { format: 'wav' }), /仅支持 MP3/);
  assert.equal(fetch.mock.callCount(), 5);
});
