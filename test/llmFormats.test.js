const assert = require('assert');
const esbuild = require('esbuild');
const { createLlmFormats, llmFormats } = require('../out/jsonl/llmFormats');
const { scripts } = require('../out/webview/scripts');

// The webview embeds createLlmFormats as source text. Pull that copy out of
// the script string - from the tsc build and from a minified esbuild bundle
// like the one vsce packages - and run every case against all of them.
function embeddedCopy(scriptText) {
    const marker = 'const llmFormats = (';
    const start = scriptText.indexOf(marker);
    assert.ok(start !== -1, 'webview scripts must embed the llmFormats factory');
    const end = scriptText.indexOf(')();', start);
    return new Function('return (' + scriptText.slice(start + marker.length, end) + ')();')();
}

function bundledScripts() {
    const result = esbuild.buildSync({
        entryPoints: [__dirname + '/../src/webview/scripts.ts'],
        bundle: true, minify: true, write: false, format: 'cjs', platform: 'node', target: 'node16'
    });
    const module = { exports: {} };
    new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
    return module.exports.scripts;
}

const implementations = [
    ['module', llmFormats],
    ['fresh factory', createLlmFormats()],
    ['webview (tsc)', embeddedCopy(scripts)],
    ['webview (minified bundle)', embeddedCopy(bundledScripts())]
];

const chat = (...messages) => ({ messages });
const cases = {
    'openai-chat': [
        chat({ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello', weight: 1 }),
        chat({ role: 'user', content: 'Weather?' }, { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Paris"}' } }] },
            { role: 'tool', tool_call_id: 'c1', content: '18C' }, { role: 'assistant', content: [{ type: 'text', text: 'It is 18C.' }] })
    ],
    'anthropic-messages': [
        { system: 'You are terse.', messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hey' }] },
        { system: 'You are terse.', messages: [{ role: 'user', content: 'Bye' }, { role: 'assistant', content: 'Bye' }] }
    ],
    'openai-preference': [
        { input: { messages: [{ role: 'user', content: 'Capital of France?' }] }, preferred_output: [{ role: 'assistant', content: 'Paris' }], non_preferred_output: [{ role: 'assistant', content: 'Lyon' }] }
    ],
    'trl-preference': [
        { prompt: 'Capital of France?', chosen: 'Paris', rejected: 'Lyon' },
        { prompt: [{ role: 'user', content: 'Hi' }], chosen: [{ role: 'assistant', content: 'Hello!' }], rejected: [{ role: 'assistant', content: 'What.' }] }
    ],
    'sharegpt': [
        { conversations: [{ from: 'human', value: 'Hi' }, { from: 'gpt', value: 'Hello' }] }
    ],
    'gemini': [
        { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }, { role: 'model', parts: [{ text: 'Hello' }] }] }
    ],
    'alpaca': [
        { instruction: 'Translate to French', input: 'cat', output: 'chat' }
    ],
    'prompt-completion': [
        { prompt: 'The sky is', completion: ' blue.' }
    ],
    'openai-batch-input': [
        { custom_id: 'r1', method: 'POST', url: '/v1/chat/completions', body: { model: 'gpt-5.4-mini', messages: [{ role: 'user', content: 'Hi' }] } },
        { custom_id: 'r2', method: 'POST', url: '/v1/responses', body: { model: 'gpt-5.4-mini', input: 'Hello' } }
    ],
    'openai-batch-output': [
        { id: 'batch_req_1', custom_id: 'r1', response: { status_code: 200, request_id: 'x', body: { model: 'gpt-5.4-mini', choices: [{ message: { role: 'assistant', content: 'Hello' } }], usage: { prompt_tokens: 3, completion_tokens: 1 } } }, error: null }
    ],
    'anthropic-batch-input': [
        { custom_id: 'req-1', params: { model: 'claude-opus-5-5', max_tokens: 1024, messages: [{ role: 'user', content: 'Hi' }] } }
    ],
    'anthropic-batch-results': [
        { custom_id: 'req-1', result: { type: 'succeeded', message: { model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text: 'Hello' }], stop_reason: 'end_turn', usage: { input_tokens: 8, output_tokens: 2 } } } },
        { custom_id: 'req-2', result: { type: 'errored', error: { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } } } }
    ],
    'gemini-batch': [
        { key: 'k1', request: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] } }
    ],
    'claude-code-session': [
        { type: 'user', uuid: 'u1', parentUuid: null, sessionId: 's', timestamp: '2026-11-01T00:00:00Z', message: { role: 'user', content: 'List files' } },
        { type: 'assistant', uuid: 'u2', parentUuid: 'u1', sessionId: 's', message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: 'ls' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } },
        { type: 'user', uuid: 'u3', parentUuid: 'u2', sessionId: 's', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a.txt' }] } },
        { type: 'summary', summary: 'Listing files', leafUuid: 'u3' }
    ],
    'codex-session': [
        { timestamp: '2026-11-01T00:00:00Z', type: 'session_meta', payload: { id: 'abc', cwd: '/tmp', cli_version: '0.60.0' } },
        { timestamp: '2026-11-01T00:00:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] } },
        { timestamp: '2026-11-01T00:00:02Z', type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{"command":["ls"]}', call_id: 'c1' } },
        { timestamp: '2026-11-01T00:00:03Z', type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: 'a.txt' } },
        { timestamp: '2026-11-01T00:00:04Z', type: 'event_msg', payload: { type: 'token_count' } }
    ],
    'hf-session-trace': [
        { type: 'session', harness: 'my-agent', id: 'abc123', name: 'what time is it' },
        { type: 'message', message: { role: 'user', content: 'what time is it?' } },
        { type: 'message', message: { role: 'assistant', content: '', toolCalls: [{ id: 't1', function: { name: 'get_time', arguments: '{}' } }] } },
        { type: 'message', message: { role: 'tool', toolCallId: 't1', content: '2026-07-01T15:00:00Z' } }
    ]
};

implementations.forEach(([name, impl]) => {
    // Every sample file is recognised as its own format and checks clean
    Object.keys(cases).forEach(id => {
        const rows = cases[id];
        const detection = impl.detectFormat(rows);
        assert.ok(detection, name + ': ' + id + ' was not detected');
        assert.strictEqual(detection.format.id, id, name + ': ' + id + ' detected as ' + detection.format.id);
        const report = impl.buildReport(id, rows);
        assert.strictEqual(report.errorCount, 0, name + ': ' + id + ' sample should have no errors: ' + JSON.stringify(report.issues));
        assert.ok(report.messages > 0, name + ': ' + id + ' should yield messages');
        rows.forEach((row, index) => {
            const conversation = impl.toConversation(id, row, index);
            assert.ok(Array.isArray(conversation.messages), name + ': ' + id + ' conversation');
        });
    });

    // Plain data is not mistaken for an LLM format
    assert.strictEqual(impl.detectFormat([{ id: 1, name: 'a' }, { id: 2, name: 'b' }]), null, name + ': plain rows');
    assert.strictEqual(impl.detectFormat([1, 2, 3]), null, name + ': bare values');
    assert.strictEqual(impl.detectFormat([]), null, name + ': empty file');
    // ... and a few odd rows don't flip a chat file to something else
    const mostlyChat = cases['openai-chat'].concat(cases['openai-chat'], [{ note: 'stray' }]);
    assert.strictEqual(impl.detectFormat(mostlyChat).format.id, 'openai-chat', name + ': mostly chat');
    // A Claude-style file with some rows lacking a system prompt stays Claude-style
    const claudeMixed = cases['anthropic-messages'].concat([{ messages: [{ role: 'user', content: 'x' }, { role: 'assistant', content: 'y' }] }]);
    assert.strictEqual(impl.detectFormat(claudeMixed).format.id, 'anthropic-messages', name + ': claude mixed');

    // Tool calls, tool results and weights survive normalisation
    const toolRow = impl.toConversation('openai-chat', cases['openai-chat'][1]);
    assert.deepStrictEqual(toolRow.messages.map(m => m.role), ['user', 'assistant', 'tool', 'assistant']);
    assert.strictEqual(toolRow.messages[1].parts[0].kind, 'tool_call');
    assert.strictEqual(toolRow.messages[1].parts[0].name, 'get_weather');
    assert.strictEqual(toolRow.messages[1].parts[0].text, JSON.stringify({ city: 'Paris' }, null, 2));
    assert.strictEqual(toolRow.messages[2].parts[0].kind, 'tool_result');
    assert.strictEqual(impl.toConversation('openai-chat', cases['openai-chat'][0]).messages[2].weight, 1);

    // Preference rows become a prompt plus two branches
    const dpo = impl.toConversation('openai-preference', cases['openai-preference'][0]);
    assert.deepStrictEqual(dpo.branches.map(b => b.label), ['Preferred', 'Non-preferred']);
    assert.strictEqual(dpo.branches[0].messages[0].parts[0].text, 'Paris');

    // ShareGPT and Gemini roles map onto user/assistant
    assert.deepStrictEqual(impl.toConversation('sharegpt', cases.sharegpt[0]).messages.map(m => m.role), ['user', 'assistant']);
    assert.deepStrictEqual(impl.toConversation('gemini', cases.gemini[0]).messages.map(m => m.role), ['user', 'assistant']);

    // Session events carry their file row, and tool-result-only user lines read as the tool
    const session = cases['claude-code-session'];
    const sessionMessages = [].concat(...session.map((row, i) => impl.toConversation('claude-code-session', row, i).messages));
    assert.deepStrictEqual(sessionMessages.map(m => m.role), ['user', 'assistant', 'tool', 'event']);
    assert.deepStrictEqual(sessionMessages.map(m => m.row), [0, 1, 2, 3]);
    assert.deepStrictEqual(sessionMessages[1].parts.map(p => p.kind), ['thinking', 'tool_call']);
    assert.strictEqual(sessionMessages[1].model, 'claude-opus-5-5');
    // Codex event_msg lines repeat response items, so they draw nothing
    assert.strictEqual(impl.toConversation('codex-session', cases['codex-session'][4], 4).messages.length, 0);

    // Batch results count successes and failures
    const results = impl.buildReport('anthropic-batch-results', cases['anthropic-batch-results']);
    assert.strictEqual(results.succeeded, 1);
    assert.strictEqual(results.failed, 1);
    assert.ok(results.issues.some(i => i.row === 1 && /errored: bad/.test(i.message)), name + ': failed result is listed');

    // --- What the checks catch ------------------------------------------
    const messagesOf = (id, rows) => impl.buildReport(id, rows).issues.map(i => i.row + ':' + i.severity + ':' + i.message);
    const has = (list, pattern, label) => assert.ok(list.some(m => pattern.test(m)), name + ': expected ' + label + ' in ' + JSON.stringify(list));

    const badChat = messagesOf('openai-chat', [
        chat({ role: 'user', content: 'only a question' }),
        chat({ role: 'robot', content: 'x' }, { role: 'assistant', content: 'y' }),
        chat({ role: 'user', content: 'x' }, { role: 'assistant', content: '' }),
        chat({ role: 'user', content: 'x', weight: 1 }, { role: 'assistant', content: 'y', weight: 0.5 }),
        chat({ role: 'user', content: 'x' }, { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'f', arguments: { not: 'a string' } } }] }, { role: 'tool', tool_call_id: 'zzz', content: 'r' }, { role: 'assistant', content: 'done' }),
        chat({ role: 'user', content: 'x' }, { role: 'assistant', content: 'y' }, { role: 'user', content: 'z' }),
        { messages: [] },
        { text: 'not a chat row' }
    ]);
    has(badChat, /^0:error:no assistant message/, 'missing assistant');
    has(badChat, /^1:error:.*unknown role "robot"/, 'unknown role');
    has(badChat, /^2:error:.*empty content/, 'empty content');
    has(badChat, /^3:error:.*"weight" is only allowed on assistant/, 'weight on user');
    has(badChat, /^3:error:.*"weight" must be 0 or 1/, 'weight value');
    has(badChat, /^4:error:.*JSON-encoded string/, 'non-string arguments');
    has(badChat, /^4:warning:.*matches no earlier tool call/, 'orphan tool result');
    has(badChat, /^5:warning:the last message is "user"/, 'last message not assistant');
    has(badChat, /^6:error:"messages" is empty/, 'empty messages');
    has(badChat, /^7:error:this row is not in OpenAI chat format/, 'foreign row');

    const badClaude = messagesOf('anthropic-messages', [
        { system: 's', messages: [{ role: 'assistant', content: 'a' }, { role: 'assistant', content: 'b' }] },
        { system: 's', messages: [{ role: 'user', content: 'a' }, { role: 'system', content: 'x' }, { role: 'assistant', content: 'b' }] }
    ]);
    has(badClaude, /^0:error:the first message must be from "user"/, 'first not user');
    has(badClaude, /^0:warning:.*should alternate/, 'no alternation');
    has(badClaude, /^1:error:.*only "user" and "assistant"/, 'system inside messages');

    const badDpo = messagesOf('openai-preference', [
        { input: { messages: [{ role: 'user', content: 'q' }] }, preferred_output: [{ role: 'user', content: 'a' }], non_preferred_output: [] },
        { input: { messages: [{ role: 'user', content: 'q' }] }, preferred_output: [{ role: 'assistant', content: 'a' }], non_preferred_output: [{ role: 'assistant', content: 'a' }] }
    ]);
    has(badDpo, /^0:error:"preferred_output" must end with an assistant/, 'preferred not assistant');
    has(badDpo, /^0:error:"non_preferred_output" must be a non-empty/, 'empty non-preferred');
    has(badDpo, /^1:warning:.*identical/, 'identical outputs');

    const badBatch = messagesOf('openai-batch-input', [
        { custom_id: 'a', method: 'GET', url: 'chat', body: { model: 'm1', stream: true } },
        { custom_id: 'a', method: 'POST', url: '/v1/chat/completions', body: { model: 'm2', messages: [{ role: 'user', content: 'x' }] } }
    ]);
    has(badBatch, /^0:error:"method" must be "POST"/, 'method');
    has(badBatch, /^0:error:"url" must be an endpoint path/, 'url');
    has(badBatch, /^0:error:"body.stream" cannot be true/, 'stream');
    has(badBatch, /^1:error:custom_id "a" is also used on row 1/, 'duplicate id');
    has(badBatch, /^-1:warning:requests name 2 different models/, 'mixed models');

    const badClaudeBatch = messagesOf('anthropic-batch-input', [
        { custom_id: 'has spaces!', params: { model: 'claude-opus-5-5', messages: [{ role: 'user', content: 'x' }] } }
    ]);
    has(badClaudeBatch, /^0:error:"custom_id" must be 1-64/, 'custom_id pattern');
    has(badClaudeBatch, /^0:error:"params.max_tokens" is missing/, 'max_tokens');

    const badShare = messagesOf('sharegpt', [{ conversations: [{ from: 'human', value: '' }] }]);
    has(badShare, /^0:error:.*empty "value"/, 'empty value');
    has(badShare, /^0:error:no gpt/, 'no gpt turn');

    const badGemini = messagesOf('gemini', [{ contents: [{ role: 'assistant', parts: [] }] }]);
    has(badGemini, /^0:error:.*role must be "user" or "model"/, 'gemini role');
    has(badGemini, /^0:error:.*has no "parts"/, 'gemini parts');

    // The issue list is capped, but every issue is still counted
    const many = Array.from({ length: 30 }, () => chat({ role: 'user', content: 'q' }));
    const capped = impl.buildReport('openai-chat', many, 10);
    assert.strictEqual(capped.issues.length, 10);
    assert.strictEqual(capped.errorCount, 30);
    assert.ok(capped.truncated);

    assert.strictEqual(impl.estimateTokens('abcdefgh'), 2);
});

console.log('llmFormats tests passed (' + Object.keys(cases).length + ' formats, ' + implementations.length + ' implementations)');
