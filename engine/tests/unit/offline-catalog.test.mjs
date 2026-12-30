import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('a previously fetched catalog survives an offline cold start and a failed update', async () => {
  const handlers = {};
  const entries = new Map();
  const cache = {
    async put(key, response) { entries.set(String(key), response); },
    async match(key) { return entries.get(String(key))?.clone(); }
  };
  let online = true;
  let body = '{"content_version":"one"}';
  const context = {
    URL, Response, Request,
    importScripts() {},
    caches: { async open() { return cache; } },
    self: { registration: { scope: 'https://app.example/' }, location: { origin: 'https://app.example' }, addEventListener(name, handler) { handlers[name] = handler; } },
    async fetch() { if (!online) throw new TypeError('offline'); return new Response(body, { status: 200 }); }
  };
  vm.runInNewContext(await readFile(new URL('../../service-worker.js', import.meta.url), 'utf8'), context);
  async function request(check) {
    let result;
    handlers.fetch({ request: new Request(`https://media.example/catalog.json?mgc=1&check=${check}`), respondWith(value) { result = value; } });
    return result;
  }
  assert.equal((await (await request(1)).json()).content_version, 'one');
  body = '{"content_version":"two","minimum_kit_version":"4.99999999-999999"}';
  assert.equal((await (await request(2)).json()).content_version, 'two', 'the player sees the incompatible catalog');
  body = 'invalid json';
  assert.equal((await (await request(3)).json()).content_version, 'one');
  online = false;
  assert.equal((await (await request(4)).json()).content_version, 'one');
});

test('fresh verification bypasses offline catalog fallback', async () => {
  const handlers = {};
  let cacheAccessed = false;
  const context = {
    URL, Response, Request, importScripts() {},
    caches: { async open() { cacheAccessed = true; throw new Error('cache must not be used'); } },
    self: { registration: { scope: 'https://app.example/' }, location: { origin: 'https://app.example' }, addEventListener(name, handler) { handlers[name] = handler; } },
    async fetch(request, options) { assert.equal(options.cache, 'no-store'); throw new TypeError('offline'); }
  };
  vm.runInNewContext(await readFile(new URL('../../service-worker.js', import.meta.url), 'utf8'), context);
  let result;
  handlers.fetch({ request: new Request('https://media.example/catalog.json?mgfresh=1'), respondWith(value) { result = value; } });
  await assert.rejects(result, /offline/);
  assert.equal(cacheAccessed, false);
});
