import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {configuredProvider, configuredProviders, streamReply, streamSentences, MAX_SENTENCE_LENGTH} from './providers.mjs';

const messages = [{role:'system', content:'Answer briefly.'}, {role:'user', content:'Привіт'}];
const json = JSON.stringify;
const sse = (...records) => records.map(x => 'data: ' + (typeof x === 'string' ? x : json(x)) + '\r\n\r\n').join('');
const textA = 'Вітаю! ';
const textB = 'Як справи?';
const result = textA + textB;
async function collect(iterable) {
  const values = [];
  for await (const value of iterable) values.push(value);
  return values;
}
function response(text) {
  const bytes = new TextEncoder().encode(text);
  let i = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (i === bytes.length) controller.close();
      else controller.enqueue(bytes.slice(i, ++i));
    },
  }));
}
const cases = {
  ollama: {
    url: 'http://127.0.0.1:11434/api/chat', auth: undefined,
    data: [
      {message:{thinking:'never surface', content:textA}, done:false},
      {message:{content:textB}, done:false},
      {done:true},
    ].map(json).join('\n'),
  },
  openai: {
    url: 'https://api.openai.com/v1/chat/completions', auth: ['authorization', 'Bearer secret'],
    data: sse({choices:[{delta:{role:'assistant'}}]}, {choices:[{delta:{content:textA}}]}, {choices:[{delta:{content:textB}}]}, '[DONE]'),
  },
  claude: {
    url: 'https://api.anthropic.com/v1/messages', auth: ['x-api-key','secret'],
    data: ': heartbeat\r\n\r\n' + sse({type:'ping'}, {type:'content_block_delta', delta:{type:'thinking_delta', thinking:'never surface'}},
      {type:'content_block_delta', delta:{type:'text_delta', text:textA}},
      {type:'content_block_delta', delta:{type:'text_delta', text:textB}}, {type:'message_stop'}),
  },
  gemini: {
    url: 'https://generativelanguage.googleapis.com/v1beta/models/model-test:streamGenerateContent?alt=sse', auth:['x-goog-api-key','secret'],
    data: sse({candidates:[{content:{parts:[{thought:true, text:'never surface'}, {text:textA}]}}]},
      {candidates:[{content:{parts:[{text:textB}]}, finishReason:'STOP'}]}),
  },
};
const envFor = PROVIDER => ({PROVIDER, CALL_PROVIDER:PROVIDER, MODEL:'model-test', OPENAI_API_KEY:'secret', ANTHROPIC_API_KEY:'secret', GEMINI_API_KEY:'secret'});
for (const [provider, fixture] of Object.entries(cases)) test(`${provider} streams actual user-facing deltas across split bytes`, async () => {
  let calls = 0;
  const got = await collect(streamReply({
    messages, env: envFor(provider),
    async fetchImpl(url, options) {
      calls++;
      assert.equal(url, fixture.url);
      assert.equal(options.redirect, 'error');
      assert.equal(options.method, 'POST');
      if (fixture.auth) assert.equal(options.headers[fixture.auth[0]], fixture.auth[1]);
      const body = JSON.parse(options.body);
      if (provider !== 'gemini') assert.equal(body.model, 'model-test');
      if (provider === 'gemini') {
        assert.deepEqual(body.systemInstruction.parts, [{text:'Answer briefly.'}]);
        assert.deepEqual(body.contents, [{role:'user', parts:[{text:'Привіт'}]}]);
      } else {
        assert.equal(body.stream, true);
        if (provider === 'claude') {
          assert.equal(body.system, 'Answer briefly.');
          assert.deepEqual(body.messages, [messages[1]]);
        } else {
          assert.deepEqual(body.messages, messages);
        }
      }
      return response(fixture.data);
    },
  }));
  assert.equal(got.join(''), result);
  assert.deepEqual(got, [textA, textB]);
  assert.equal(calls, 1);
});

test('default calls use Ollama; explicitly selected demo remains offline', async () => {
  const unfetched = async () => assert.fail('demo fetched');
  assert.equal(configuredProvider({PROVIDER:'openai', OPENAI_API_KEY:'  '}), 'ollama');
  for (const [locale, expected] of [['uk-UA', /^Привіт/], ['en-GB', /^Hi/], ['pl-PL', /^Cześć/]]) {
    const output = await collect(streamReply({messages, locale, env:{CALL_PROVIDER:'demo'}, fetchImpl:unfetched}));
    assert.match(output[0], expected);
    assert.equal(output.length, 2);
  }
  assert.equal(configuredProvider({PROVIDER:'ollama', CALL_PROVIDER:'demo'}), 'demo');
});

test('provider errors and premature streams are sanitized and do not look like successful turns', async () => {
  for (const [data, error] of [
    [sse({type:'error', error:{message:'do not leak secret'}}), /^Error: Call provider stream failed$/],
    [sse({type:'content_block_delta', delta:{type:'text_delta', text:'Мить'}}), /Incomplete call provider stream/],
    [sse('!!!'), /Invalid call provider frame/],
    [sse('!'.repeat(130_000) + '!'.repeat(2_000)), /frame too large/],
  ]) {
    // Limit this test's chunk count; the framing cases above already split every byte.
    await assert.rejects(collect(streamReply({messages, env:envFor('claude'), fetchImpl:async () => new Response(data)})), error);
  }
});

test('Ollama rejects an external origin before fetch; abort blocks any provider before fetch', async () => {
  const unfetched = async () => assert.fail('called');
  await assert.rejects(collect(streamReply({messages, env:{CALL_PROVIDER:'ollama', OLLAMA_URL:'https://example.test'}, fetchImpl:unfetched})), /loopback/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(collect(streamReply({messages, env:{}, signal:controller.signal, fetchImpl:unfetched})), {name:'AbortError'});
});

test('real local HTTP test: one sentence arrives before model completion; then abort cancels the hanging stream', async t => {
  let socketClosed = false;
  const upstream = createServer((req, res) => {
    req.resume();
    assert.equal(req.url, '/api/chat');
    res.writeHead(200, {'content-type': 'application/x-ndjson'});
    res.write(json({message:{content:'Перший рядок.'}, done:false}) + '\n');
    res.on('close', () => {socketClosed = true;});
  }).listen(0, '127.0.0.1');
  t.after(() => {upstream.closeAllConnections(); upstream.close();});
  await once(upstream, 'listening');
  const controller = new AbortController();
  const sentences = streamSentences(streamReply({
    messages, signal:controller.signal,
    env:{CALL_PROVIDER:'ollama', OLLAMA_URL:`http://127.0.0.1:${upstream.address().port}`},
  }));
  assert.deepEqual(await sentences.next(), {value:'Перший рядок.', done:false});
  assert.equal(socketClosed, false);
  controller.abort();
  await assert.rejects(sentences.next(), {name:'AbortError'});
});

test('configured timeout aborts body reads, not only headers', async t => {
  const upstream = createServer((req, res) => {
    req.resume();
    res.writeHead(200, {'content-type':'application/x-ndjson'});
    res.flushHeaders();
  }).listen(0, '127.0.0.1');
  t.after(() => {upstream.closeAllConnections(); upstream.close();});
  await once(upstream, 'listening');
  await assert.rejects(collect(streamReply({
    messages,
    env:{CALL_PROVIDER:'ollama', OLLAMA_URL:`http://127.0.0.1:${upstream.address().port}`, CALL_PROVIDER_TIMEOUT_MS:'100'},
  })), {name:'TimeoutError'});
});

test('sentence splitter preserves decimals, localized abbreviations, quotes and ellipsis across chunks', async () => {
  assert.deepEqual(
    await collect(streamSentences(['Д-р. О.', ' Петренко сказав: «Це 3.', '14!', '»', ' А далі.', '..', ' Щось ще?'], 'uk')),
    ['Д-р. О. Петренко сказав: «Це 3.14!»', 'А далі...', 'Щось ще?'],
  );
  assert.deepEqual(await collect(streamSentences(['Call Dr.', ' Williams. Next?'], 'en')), ['Call Dr. Williams.', 'Next?']);
  assert.deepEqual(await collect(streamSentences(['To np.', ' herbata. A ty?'], 'pl')), ['To np. herbata.', 'A ty?']);
});

test('sentence splitter bounds unpunctuated speech and does not split UTF-16 surrogate pairs', async () => {
  const input = 'a' + '🙂'.repeat(MAX_SENTENCE_LENGTH * 2) + '.';
  const values = await collect(streamSentences([input]));
  assert.equal(values.join(''), input);
  assert.ok(values.every(x => x.length <= MAX_SENTENCE_LENGTH && !/[\uD800-\uDBFF]$/u.test(x)));
});

test('auto is cloud first only for configured keys; honors priority and retains local fallback',()=>{
  assert.deepEqual(configuredProviders({}),['ollama','demo']);
  assert.deepEqual(configuredProviders({ANTHROPIC_API_KEY:'a',OPENAI_API_KEY:'o'}),['claude','openai','ollama','demo']);
  assert.deepEqual(configuredProviders({ANTHROPIC_API_KEY:'a',OPENAI_API_KEY:'o',CALL_CLOUD_ORDER:'openai,gemini,claude'}),['openai','claude','ollama','demo']);
  assert.deepEqual(configuredProviders({CALL_PROVIDER:'ollama',OPENAI_API_KEY:'o'}),['ollama','demo']);
  assert.throws(()=>configuredProviders({CALL_CLOUD_ORDER:'openai,ollama'}),/CALL_CLOUD_ORDER/);
  assert.throws(()=>configuredProviders({CALL_CLOUD_ORDER:'openai,openai'}),/CALL_CLOUD_ORDER/);
});

test('OpenAI Luna uses its non-reasoning stream and a pinned cloud CALL_MODEL does not leak to Ollama',async()=>{
  await collect(streamReply({messages,env:{OPENAI_API_KEY:'fake'},fetchImpl:async (url,req)=>{
    const data=JSON.parse(req.body);
    assert.equal(data.model,'gpt-6-luna');
    assert.equal(data.reasoning_effort,'none');
    return response(cases.openai.data);
  }}));
  await collect(streamReply({messages,provider:'ollama',env:{CALL_PROVIDER:'openai',CALL_MODEL:'other-cloud-model'},
    fetchImpl:async (url,req)=>{
      assert.equal(JSON.parse(req.body).model,'gemma3:1b');
      return response(cases.ollama.data);
    }
  }));
});

test('first phrase can yield on a clause or at 12 complete words before the answer finishes',async()=>{
  async function* chunks(){
    yield 'Я бачу як уважно ти вивчав цю історію,';
    yield ' і розумію чому. Чим вона завершується?';
  }
  assert.deepEqual(await collect(streamSentences(chunks(),'uk',{firstWords:12})),
    ['Я бачу як уважно ти вивчав цю історію,','і розумію чому.','Чим вона завершується?']);
  assert.deepEqual(await collect(streamSentences(['1 2 3 4 5 6 7 8 9 10 11 до','бре і тепер.'],'uk',{firstWords:12})),
    ['1 2 3 4 5 6 7 8 9 10 11 добре','і тепер.']);
});

test('Gemini LLM alias is cloud-first only with a configured key; call override wins',()=>{
 assert.deepEqual(configuredProviders({LLM_PROVIDER:'gemini',GEMINI_API_KEY:'synthetic-fixture'}),['gemini','ollama','demo']);
 assert.deepEqual(configuredProviders({LLM_PROVIDER:'gemini',GEMINI_API_KEY:''}),['ollama','demo']);
 assert.deepEqual(configuredProviders({CALL_PROVIDER:'ollama',LLM_PROVIDER:'gemini',GEMINI_API_KEY:'synthetic-fixture'}),['ollama','demo']);
});
