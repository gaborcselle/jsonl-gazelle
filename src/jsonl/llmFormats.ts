/**
 * LLM / chat-format awareness: recognise the JSONL shapes that LLM tooling
 * reads and writes, turn a row into a conversation the webview can draw, and
 * check a whole file the way a fine-tuning or batch upload would.
 *
 * The webview cannot import this module, so everything lives inside one
 * self-contained factory: `scripts.ts` embeds `createLlmFormats.toString()`
 * and calls it, and the extension side calls it directly. Keep it that way -
 * no imports, no references to anything outside the function, and no syntax
 * newer than ES2020 (tsc must not emit helpers the webview copy can't see).
 * `test/llmFormats.test.js` runs both copies.
 */

export type LlmFormatId =
    | 'openai-chat'
    | 'anthropic-messages'
    | 'openai-preference'
    | 'trl-preference'
    | 'sharegpt'
    | 'gemini'
    | 'alpaca'
    | 'prompt-completion'
    | 'openai-batch-input'
    | 'openai-batch-output'
    | 'anthropic-batch-input'
    | 'anthropic-batch-results'
    | 'gemini-batch'
    | 'claude-code-session'
    | 'codex-session'
    | 'hf-session-trace';

export interface ChatPart {
    kind: 'text' | 'image' | 'tool_call' | 'tool_result' | 'thinking' | 'other';
    text?: string;
    name?: string;
    id?: string;
    isError?: boolean;
}

export interface ChatMessage {
    role: string;
    parts: ChatPart[];
    name?: string;
    weight?: number;
    model?: string;
    /** File row the message came from (set for whole-file session formats). */
    row?: number;
}

export interface ChatBranch {
    label: string;
    messages: ChatMessage[];
}

export interface Conversation {
    messages: ChatMessage[];
    /** Competing endings (preference data: chosen / rejected). */
    branches?: ChatBranch[];
    /** Short facts about the row shown above the conversation. */
    meta?: [string, string][];
}

export interface LlmIssue {
    row: number;
    severity: 'error' | 'warning';
    message: string;
}

export interface LlmFormatInfo {
    id: LlmFormatId;
    label: string;
    description: string;
    /** 'row': every line is its own conversation. 'file': the file is one session, a line per event. */
    scope: 'row' | 'file';
}

export interface LlmDetection {
    format: LlmFormatInfo;
    /** Share of the sampled object rows that match, 0..1. */
    confidence: number;
}

export interface LlmReport {
    rows: number;
    conversations: number;
    messages: number;
    maxTurns: number;
    roleCounts: Record<string, number>;
    estimatedTokens: number;
    maxRowTokens: number;
    models: Record<string, number>;
    succeeded: number;
    failed: number;
    issues: LlmIssue[];
    errorCount: number;
    warningCount: number;
    /** More issues were found than are listed. */
    truncated: boolean;
}

export interface LlmFormats {
    FORMATS: Record<LlmFormatId, LlmFormatInfo>;
    detectFormat(rows: any[], sampleSize?: number): LlmDetection | null;
    matchesFormat(id: LlmFormatId, row: any): boolean;
    toConversation(id: LlmFormatId, row: any, rowIndex?: number): Conversation;
    buildReport(id: LlmFormatId, rows: any[], maxIssues?: number): LlmReport;
    estimateTokens(text: string): number;
}

export function createLlmFormats(): LlmFormats {
    const FORMATS: any = {
        'openai-chat': {
            label: 'OpenAI chat',
            description: 'Chat fine-tuning or eval data: a "messages" array of {role, content} per line (OpenAI, Azure, Mistral, Together, Fireworks, and most open-source trainers).',
            scope: 'row'
        },
        'anthropic-messages': {
            label: 'Claude messages',
            description: 'Claude-style conversations: a top-level "system" string plus alternating user/assistant "messages" (Amazon Bedrock fine-tuning).',
            scope: 'row'
        },
        'openai-preference': {
            label: 'OpenAI preference (DPO)',
            description: 'Direct preference optimization data: "input" messages with a "preferred_output" and a "non_preferred_output".',
            scope: 'row'
        },
        'trl-preference': {
            label: 'Preference (prompt / chosen / rejected)',
            description: 'Preference pairs as Hugging Face TRL reads them for DPO, ORPO and reward modelling.',
            scope: 'row'
        },
        'sharegpt': {
            label: 'ShareGPT',
            description: 'A "conversations" array of {from, value} turns (human / gpt / system), used by Axolotl, LLaMA-Factory and many Hugging Face datasets.',
            scope: 'row'
        },
        'gemini': {
            label: 'Gemini contents',
            description: 'Gemini / Vertex AI tuning data: "contents" with user / model roles and "parts".',
            scope: 'row'
        },
        'alpaca': {
            label: 'Alpaca instruction',
            description: 'Instruction tuning rows: "instruction", optional "input", and "output".',
            scope: 'row'
        },
        'prompt-completion': {
            label: 'Prompt / completion',
            description: 'One "prompt" and one "completion" per line (completion-style fine-tuning and evals).',
            scope: 'row'
        },
        'openai-batch-input': {
            label: 'OpenAI Batch requests',
            description: 'Batch API input: "custom_id", "method", "url" and the request "body" per line.',
            scope: 'row'
        },
        'openai-batch-output': {
            label: 'OpenAI Batch results',
            description: 'Batch API output: "custom_id" with the "response" (status and body) or an "error" per line.',
            scope: 'row'
        },
        'anthropic-batch-input': {
            label: 'Claude Batch requests',
            description: 'Message Batches requests: "custom_id" and the Messages API "params" per line.',
            scope: 'row'
        },
        'anthropic-batch-results': {
            label: 'Claude Batch results',
            description: 'Message Batches results: "custom_id" and a "result" of type succeeded / errored / canceled / expired. Results are not in request order - match them by custom_id.',
            scope: 'row'
        },
        'gemini-batch': {
            label: 'Gemini Batch',
            description: 'Gemini Batch API lines: a "key" with a "request" (input) or a "response" (output).',
            scope: 'row'
        },
        'claude-code-session': {
            label: 'Claude Code session',
            description: 'A Claude Code transcript (~/.claude/projects) or `claude -p --output-format stream-json` output: one event per line, the whole file is one session.',
            scope: 'file'
        },
        'codex-session': {
            label: 'Codex session',
            description: 'A Codex CLI rollout (~/.codex/sessions): {timestamp, type, payload} events, the whole file is one session.',
            scope: 'file'
        },
        'hf-session-trace': {
            label: 'Session trace (STS)',
            description: 'Hugging Face Session Trace Simple Format: a "session" header line, then one "message" line per turn.',
            scope: 'file'
        }
    };
    Object.keys(FORMATS).forEach(function (id) { FORMATS[id].id = id; });

    const CHAT_ROLES: any = { system: 1, developer: 1, user: 1, assistant: 1, tool: 1, function: 1 };
    const SHAREGPT_ROLES: any = { system: 'system', human: 'user', user: 'user', gpt: 'assistant', assistant: 'assistant', bot: 'assistant', chatgpt: 'assistant', tool: 'tool', function_call: 'assistant', observation: 'tool', function: 'tool' };
    const ANTHROPIC_CUSTOM_ID = /^[a-zA-Z0-9_-]{1,64}$/;

    function isObject(value: any): boolean {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }
    function has(obj: any, key: string): boolean {
        return isObject(obj) && Object.prototype.hasOwnProperty.call(obj, key);
    }
    function isNonEmptyString(value: any): boolean {
        return typeof value === 'string' && value.trim().length > 0;
    }
    function isMessageList(value: any): boolean {
        return Array.isArray(value) && value.length > 0 &&
            value.every(function (m: any) { return isObject(m) && typeof m.role === 'string'; });
    }
    function stringify(value: any): string {
        if (typeof value === 'string') return value;
        if (value === undefined) return '';
        try { return JSON.stringify(value, null, 2); } catch { return String(value); }
    }
    function prettyArgs(value: any): string {
        if (typeof value === 'string') {
            try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; }
        }
        return stringify(value);
    }

    // --- Shape matchers -------------------------------------------------

    function matchesFormat(id: string, row: any): boolean {
        if (!isObject(row)) return false;
        switch (id) {
            case 'openai-chat':
                return Array.isArray(row.messages) && !has(row, 'custom_id') && !isNonEmptyString(row.system) &&
                    (row.messages.length === 0 || isObject(row.messages[0]) && typeof row.messages[0].role === 'string');
            case 'anthropic-messages':
                return Array.isArray(row.messages) && !has(row, 'custom_id') &&
                    (typeof row.system === 'string' || Array.isArray(row.system));
            case 'openai-preference':
                return has(row, 'preferred_output') && has(row, 'non_preferred_output');
            case 'trl-preference':
                return has(row, 'chosen') && has(row, 'rejected');
            case 'sharegpt':
                return Array.isArray(row.conversations) && (row.conversations.length === 0 ||
                    isObject(row.conversations[0]) && (has(row.conversations[0], 'from') || has(row.conversations[0], 'value')));
            case 'gemini':
                return Array.isArray(row.contents) && !has(row, 'key') && !has(row, 'request');
            case 'alpaca':
                return has(row, 'instruction') && (has(row, 'output') || has(row, 'response'));
            case 'prompt-completion':
                return has(row, 'prompt') && has(row, 'completion');
            case 'openai-batch-input':
                return has(row, 'custom_id') && has(row, 'body') && (has(row, 'url') || has(row, 'method'));
            case 'openai-batch-output':
                return has(row, 'custom_id') && has(row, 'response') && (has(row, 'error') || has(row, 'id'));
            case 'anthropic-batch-input':
                return has(row, 'custom_id') && isObject(row.params);
            case 'anthropic-batch-results':
                return has(row, 'custom_id') && isObject(row.result) && typeof row.result.type === 'string';
            case 'gemini-batch':
                return has(row, 'key') && (isObject(row.request) || isObject(row.response) || has(row, 'error'));
            case 'claude-code-session':
                if (typeof row.type !== 'string') return false;
                if (has(row, 'sessionId') || has(row, 'session_id')) return true;
                // Lines with no session id of their own: summaries, snapshots
                return has(row, 'leafUuid') || (has(row, 'uuid') && (has(row, 'parentUuid') || isObject(row.message))) ||
                    (row.type === 'file-history-snapshot' && has(row, 'messageId'));
            case 'codex-session':
                return typeof row.type === 'string' && has(row, 'timestamp') && isObject(row.payload);
            case 'hf-session-trace':
                return (row.type === 'session' && has(row, 'harness')) ||
                    (row.type === 'message' && isObject(row.message) && typeof row.message.role === 'string');
        }
        return false;
    }

    // Most specific first: when two formats match a row equally often, the
    // one listed earlier wins (a batch line also has "messages" in its body,
    // a Claude-style row is also a chat row, ...)
    const DETECTION_ORDER = [
        'hf-session-trace', 'codex-session', 'claude-code-session',
        'anthropic-batch-results', 'anthropic-batch-input', 'openai-batch-output', 'openai-batch-input', 'gemini-batch',
        'openai-preference', 'trl-preference',
        'anthropic-messages', 'openai-chat', 'sharegpt', 'gemini', 'alpaca', 'prompt-completion'
    ];

    function detectFormat(rows: any[], sampleSize?: number): any {
        if (!Array.isArray(rows) || rows.length === 0) return null;
        const limit = Math.min(rows.length, sampleSize || 200);
        let objects = 0;
        const counts: any = {};
        for (let i = 0; i < limit; i++) {
            const row = rows[i];
            if (!isObject(row)) continue;
            objects++;
            for (let j = 0; j < DETECTION_ORDER.length; j++) {
                const id = DETECTION_ORDER[j];
                if (matchesFormat(id, row)) counts[id] = (counts[id] || 0) + 1;
            }
        }
        if (objects === 0) return null;
        // A Claude-style file often has a few rows without a system prompt,
        // which look like plain chat rows on their own: count those for it too
        if (counts['anthropic-messages'] && counts['openai-chat']) {
            counts['anthropic-messages'] += counts['openai-chat'];
        }
        let best: string | null = null;
        for (let j = 0; j < DETECTION_ORDER.length; j++) {
            const id = DETECTION_ORDER[j];
            if (counts[id] && (best === null || counts[id] > counts[best])) best = id;
        }
        if (best === null) return null;
        const confidence = Math.min(1, counts[best] / objects);
        // A session file is mostly made of its own event lines; anything
        // else needs a clear majority so ordinary data isn't mislabelled
        if (confidence < 0.6) return null;
        return { format: FORMATS[best], confidence: confidence };
    }

    // --- Content normalisation -----------------------------------------

    function partsFromContent(content: any): any[] {
        if (content === null || content === undefined) return [];
        if (typeof content === 'string') return content.length ? [{ kind: 'text', text: content }] : [];
        if (!Array.isArray(content)) {
            if (isObject(content)) return partsFromContent([content]);
            return [{ kind: 'text', text: stringify(content) }];
        }
        const parts: any[] = [];
        content.forEach(function (block: any) {
            if (typeof block === 'string') { parts.push({ kind: 'text', text: block }); return; }
            if (!isObject(block)) { parts.push({ kind: 'other', text: stringify(block) }); return; }
            const type = block.type;
            if (type === 'text' || type === 'input_text' || type === 'output_text' || (!type && typeof block.text === 'string' && !block.thought)) {
                parts.push({ kind: 'text', text: String(block.text) });
            } else if (type === 'thinking' || type === 'reasoning' || (block.thought === true && typeof block.text === 'string')) {
                const text = typeof block.thinking === 'string' ? block.thinking
                    : typeof block.text === 'string' ? block.text
                    : Array.isArray(block.summary) ? block.summary.map(function (s: any) { return s && s.text ? s.text : ''; }).join('\n')
                    : '';
                parts.push({ kind: 'thinking', text: text || '(thinking not shown)' });
            } else if (type === 'redacted_thinking') {
                parts.push({ kind: 'thinking', text: '(redacted)' });
            } else if (type === 'image' || type === 'image_url' || type === 'input_image' || has(block, 'inlineData') || has(block, 'inline_data') || has(block, 'fileData')) {
                const url = block.image_url && (block.image_url.url || block.image_url) ||
                    (block.source && (block.source.url || block.source.media_type)) ||
                    (block.inlineData && block.inlineData.mimeType) || (block.fileData && (block.fileData.fileUri || block.fileData.mimeType));
                const label = typeof url === 'string' && url.indexOf('data:') === 0 ? url.slice(0, url.indexOf(',') > 0 ? url.indexOf(',') : 40) : url;
                parts.push({ kind: 'image', text: typeof label === 'string' ? label : 'image' });
            } else if (type === 'tool_use' || type === 'server_tool_use' || type === 'function_call' || has(block, 'functionCall')) {
                const call = block.functionCall || block;
                parts.push({ kind: 'tool_call', name: call.name, id: block.id || block.call_id, text: prettyArgs(call.input !== undefined ? call.input : call.arguments !== undefined ? call.arguments : call.args) });
            } else if (type === 'tool_result' || type === 'function_call_output' || has(block, 'functionResponse') || /_tool_result$/.test(type || '')) {
                const result = block.functionResponse ? block.functionResponse.response : block.content !== undefined ? block.content : block.output;
                const inner = Array.isArray(result) ? partsFromContent(result).map(function (p: any) { return p.text || ''; }).join('\n') : stringify(result);
                parts.push({ kind: 'tool_result', id: block.tool_use_id || block.call_id, name: block.functionResponse ? block.functionResponse.name : undefined, text: inner, isError: block.is_error === true });
            } else {
                parts.push({ kind: 'other', name: type, text: stringify(block) });
            }
        });
        return parts;
    }

    // An OpenAI-style message: {role, content, name, tool_calls, tool_call_id, function_call, weight}
    function chatMessage(m: any): any {
        if (!isObject(m)) return { role: 'invalid', parts: [{ kind: 'other', text: stringify(m) }] };
        const role = typeof m.role === 'string' ? m.role : '(no role)';
        let parts: any[];
        if (role === 'tool' || role === 'function') {
            const text = Array.isArray(m.content) ? partsFromContent(m.content).map(function (p: any) { return p.text || ''; }).join('\n') : stringify(m.content);
            parts = [{ kind: 'tool_result', id: m.tool_call_id, name: m.name, text: text }];
        } else {
            parts = partsFromContent(m.content);
        }
        if (typeof m.reasoning_content === 'string' && m.reasoning_content) {
            parts.unshift({ kind: 'thinking', text: m.reasoning_content });
        }
        if (Array.isArray(m.tool_calls)) {
            m.tool_calls.forEach(function (call: any) {
                const fn = call && call.function || {};
                parts.push({ kind: 'tool_call', id: call && call.id, name: fn.name, text: prettyArgs(fn.arguments) });
            });
        }
        if (isObject(m.function_call)) {
            parts.push({ kind: 'tool_call', name: m.function_call.name, text: prettyArgs(m.function_call.arguments) });
        }
        const message: any = { role: role, parts: parts };
        if (typeof m.name === 'string' && role !== 'tool') message.name = m.name;
        if (typeof m.weight === 'number') message.weight = m.weight;
        return message;
    }

    function chatMessages(list: any): any[] {
        return Array.isArray(list) ? list.map(chatMessage) : [];
    }

    function systemMessage(system: any): any[] {
        if (system === undefined || system === null || system === '') return [];
        if (isObject(system) && Array.isArray(system.parts)) {
            return [{ role: 'system', parts: partsFromContent(system.parts) }];
        }
        return [{ role: 'system', parts: partsFromContent(system) }];
    }

    function geminiMessages(contents: any): any[] {
        if (!Array.isArray(contents)) return [];
        return contents.map(function (c: any) {
            if (!isObject(c)) return { role: 'invalid', parts: [{ kind: 'other', text: stringify(c) }] };
            const role = c.role === 'model' ? 'assistant' : (typeof c.role === 'string' ? c.role : 'user');
            return { role: role, parts: partsFromContent(c.parts) };
        });
    }

    // A chat value that may be a string, one message, or a list of messages
    function looseMessages(value: any, role: string): any[] {
        if (isMessageList(value)) return chatMessages(value);
        if (isObject(value) && typeof value.role === 'string') return [chatMessage(value)];
        if (value === undefined || value === null) return [];
        return [{ role: role, parts: partsFromContent(typeof value === 'string' ? value : stringify(value)) }];
    }

    // The request body of an OpenAI batch line: chat completions, responses, or completions
    function openaiRequestMessages(body: any): any[] {
        if (!isObject(body)) return [];
        const out: any[] = [];
        if (typeof body.instructions === 'string') out.push({ role: 'system', parts: partsFromContent(body.instructions) });
        if (Array.isArray(body.messages)) return out.concat(chatMessages(body.messages));
        if (typeof body.input === 'string') return out.concat([{ role: 'user', parts: partsFromContent(body.input) }]);
        if (Array.isArray(body.input)) return out.concat(responsesItems(body.input));
        if (body.prompt !== undefined) return out.concat([{ role: 'user', parts: partsFromContent(stringify(body.prompt)) }]);
        return out;
    }

    // Responses API items: messages, function calls and their outputs, reasoning
    function responsesItems(items: any[]): any[] {
        const out: any[] = [];
        items.forEach(function (item: any) {
            if (!isObject(item)) return;
            if (typeof item.role === 'string' && (item.type === undefined || item.type === 'message')) {
                out.push({ role: item.role, parts: partsFromContent(item.content) });
            } else if (item.type === 'function_call' || item.type === 'custom_tool_call' || item.type === 'local_shell_call') {
                out.push({ role: 'assistant', parts: [{ kind: 'tool_call', id: item.call_id, name: item.name || item.type, text: prettyArgs(item.arguments !== undefined ? item.arguments : item.input !== undefined ? item.input : item.action) }] });
            } else if (item.type === 'function_call_output' || item.type === 'custom_tool_call_output' || item.type === 'local_shell_call_output') {
                out.push({ role: 'tool', parts: [{ kind: 'tool_result', id: item.call_id, text: stringify(item.output) }] });
            } else if (item.type === 'reasoning') {
                const text = Array.isArray(item.summary) ? item.summary.map(function (s: any) { return s && s.text ? s.text : ''; }).join('\n') : '';
                out.push({ role: 'assistant', parts: [{ kind: 'thinking', text: text || '(reasoning not shown)' }] });
            } else {
                out.push({ role: 'event', parts: [{ kind: 'other', name: item.type, text: stringify(item) }] });
            }
        });
        return out;
    }

    function openaiResponseMessages(body: any): any[] {
        if (!isObject(body)) return [];
        if (Array.isArray(body.choices)) {
            return body.choices.map(function (choice: any) {
                if (choice && isObject(choice.message)) return chatMessage(choice.message);
                return { role: 'assistant', parts: partsFromContent(choice && choice.text) };
            });
        }
        if (Array.isArray(body.output)) return responsesItems(body.output);
        return [];
    }

    function anthropicMessages(params: any): any[] {
        if (!isObject(params)) return [];
        return systemMessage(params.system).concat(chatMessages(params.messages));
    }

    function geminiResponseMessages(response: any): any[] {
        if (!isObject(response) || !Array.isArray(response.candidates)) return [];
        return response.candidates.map(function (c: any) {
            return { role: 'assistant', parts: partsFromContent(c && c.content && c.content.parts) };
        });
    }

    function meta(pairs: any[]): any[] {
        return pairs.filter(function (p: any) { return p[1] !== undefined && p[1] !== null && p[1] !== ''; })
            .map(function (p: any) { return [p[0], typeof p[1] === 'string' ? p[1] : stringify(p[1])]; });
    }

    // Session formats: one file line becomes zero or more messages
    function claudeCodeEvent(row: any, rowIndex: any): any[] {
        const at = function (m: any) { m.row = rowIndex; return m; };
        if (row.type === 'summary') return [at({ role: 'event', parts: [{ kind: 'other', name: 'summary', text: String(row.summary || '') }] })];
        if (row.type === 'result') {
            const text = typeof row.result === 'string' ? row.result : (row.subtype || 'result');
            return [at({ role: 'event', parts: [{ kind: 'other', name: 'result' + (row.is_error ? ' (error)' : ''), text: text }] })];
        }
        if (row.type === 'system') {
            const text = typeof row.content === 'string' ? row.content : [row.subtype, row.model, row.cwd].filter(Boolean).join(' · ');
            return [at({ role: 'event', parts: [{ kind: 'other', name: 'system', text: text }] })];
        }
        if ((row.type === 'user' || row.type === 'assistant') && isObject(row.message)) {
            const m = row.message;
            const message: any = { role: typeof m.role === 'string' ? m.role : row.type, parts: partsFromContent(m.content) };
            // A user line that only carries tool results is the tool talking
            if (message.role === 'user' && message.parts.length > 0 && message.parts.every(function (p: any) { return p.kind === 'tool_result'; })) {
                message.role = 'tool';
            }
            if (typeof m.model === 'string') message.model = m.model;
            if (row.isSidechain) message.name = 'subagent';
            return [at(message)];
        }
        return [];
    }

    function codexEvent(row: any, rowIndex: any): any[] {
        const p = row.payload || {};
        const at = function (m: any) { m.row = rowIndex; return m; };
        if (row.type === 'session_meta') {
            return [at({ role: 'event', parts: [{ kind: 'other', name: 'session', text: [p.id, p.cwd, p.cli_version, p.model_provider].filter(Boolean).join(' · ') }] })];
        }
        if (row.type === 'response_item') {
            return responsesItems([p]).map(at);
        }
        if (row.type === 'turn_context' && p.model) {
            return [at({ role: 'event', parts: [{ kind: 'other', name: 'turn', text: [p.model, p.approval_policy, p.cwd].filter(Boolean).join(' · ') }] })];
        }
        // event_msg lines repeat what response_item lines already hold
        return [];
    }

    function stsEvent(row: any, rowIndex: any): any[] {
        if (row.type === 'session') {
            return [{ role: 'event', row: rowIndex, parts: [{ kind: 'other', name: 'session', text: [row.name, row.harness, row.id].filter(Boolean).join(' · ') }] }];
        }
        if (row.type !== 'message' || !isObject(row.message)) return [];
        const m = row.message;
        const parts: any[] = [];
        if (typeof m.reasoningContent === 'string' && m.reasoningContent) parts.push({ kind: 'thinking', text: m.reasoningContent });
        if (m.role === 'tool') {
            parts.push({ kind: 'tool_result', id: m.toolCallId, text: stringify(m.content) });
        } else {
            partsFromContent(m.content).forEach(function (part: any) { parts.push(part); });
        }
        if (Array.isArray(m.toolCalls)) {
            m.toolCalls.forEach(function (call: any) {
                const fn = call && call.function || {};
                parts.push({ kind: 'tool_call', id: call && call.id, name: fn.name, text: prettyArgs(fn.arguments) });
            });
        }
        const message: any = { role: m.role, parts: parts, row: rowIndex };
        if (typeof m.model === 'string') message.model = m.model;
        return [message];
    }

    function toConversation(id: string, row: any, rowIndex?: number): any {
        if (!isObject(row)) return { messages: [] };
        switch (id) {
            case 'openai-chat':
            case 'anthropic-messages':
                return {
                    messages: systemMessage(row.system).concat(chatMessages(row.messages)),
                    meta: meta([['tools', Array.isArray(row.tools) ? row.tools.length + ' defined' : undefined]])
                };
            case 'openai-preference':
                return {
                    messages: chatMessages(row.input && row.input.messages),
                    branches: [
                        { label: 'Preferred', messages: looseMessages(row.preferred_output, 'assistant') },
                        { label: 'Non-preferred', messages: looseMessages(row.non_preferred_output, 'assistant') }
                    ]
                };
            case 'trl-preference':
                return {
                    messages: looseMessages(row.prompt, 'user'),
                    branches: [
                        { label: 'Chosen', messages: looseMessages(row.chosen, 'assistant') },
                        { label: 'Rejected', messages: looseMessages(row.rejected, 'assistant') }
                    ]
                };
            case 'sharegpt': {
                const messages = systemMessage(row.system).concat((row.conversations || []).map(function (turn: any) {
                    if (!isObject(turn)) return { role: 'invalid', parts: [{ kind: 'other', text: stringify(turn) }] };
                    const from = typeof turn.from === 'string' ? turn.from : '(no from)';
                    const role = SHAREGPT_ROLES[from.toLowerCase()] || from;
                    const part = from === 'function_call'
                        ? { kind: 'tool_call', text: prettyArgs(turn.value) }
                        : (from === 'observation' || from === 'function') ? { kind: 'tool_result', text: stringify(turn.value) }
                        : null;
                    const msg: any = { role: role, parts: part ? [part] : partsFromContent(turn.value) };
                    if (typeof turn.weight === 'number') msg.weight = turn.weight;
                    return msg;
                }));
                return { messages: messages };
            }
            case 'gemini':
                return { messages: systemMessage(row.systemInstruction || row.system_instruction).concat(geminiMessages(row.contents)) };
            case 'alpaca': {
                const prompt = String(row.instruction === undefined ? '' : stringify(row.instruction)) +
                    (isNonEmptyString(row.input) ? '\n\n' + row.input : '');
                return {
                    messages: systemMessage(row.system).concat([
                        { role: 'user', parts: partsFromContent(prompt) },
                        { role: 'assistant', parts: partsFromContent(stringify(row.output !== undefined ? row.output : row.response)) }
                    ])
                };
            }
            case 'prompt-completion':
                return {
                    messages: looseMessages(row.prompt, 'user').concat(looseMessages(row.completion, 'assistant'))
                };
            case 'openai-batch-input':
                return {
                    messages: openaiRequestMessages(row.body),
                    meta: meta([['custom_id', row.custom_id], ['endpoint', [row.method, row.url].filter(Boolean).join(' ')], ['model', row.body && row.body.model]])
                };
            case 'openai-batch-output': {
                const response = row.response || {};
                return {
                    messages: openaiResponseMessages(response.body).concat(row.error ? [{ role: 'error', parts: [{ kind: 'text', text: stringify(row.error) }] }] : []),
                    meta: meta([['custom_id', row.custom_id], ['status', response.status_code], ['model', response.body && response.body.model],
                        ['usage', response.body && response.body.usage ? [response.body.usage.prompt_tokens || response.body.usage.input_tokens, response.body.usage.completion_tokens || response.body.usage.output_tokens].join(' in / ') + ' out' : undefined]])
                };
            }
            case 'anthropic-batch-input':
                return {
                    messages: anthropicMessages(row.params),
                    meta: meta([['custom_id', row.custom_id], ['model', row.params && row.params.model], ['max_tokens', row.params && row.params.max_tokens]])
                };
            case 'anthropic-batch-results': {
                const result = row.result || {};
                const message = result.message || {};
                const messages = result.type === 'succeeded'
                    ? [{ role: 'assistant', parts: partsFromContent(message.content), model: message.model }]
                    : [{ role: 'error', parts: [{ kind: 'text', text: result.type + (result.error ? ': ' + stringify(result.error.error || result.error) : '') }] }];
                return {
                    messages: messages,
                    meta: meta([['custom_id', row.custom_id], ['result', result.type], ['stop_reason', message.stop_reason],
                        ['usage', message.usage ? message.usage.input_tokens + ' in / ' + message.usage.output_tokens + ' out' : undefined]])
                };
            }
            case 'gemini-batch': {
                const request = row.request || {};
                const messages = systemMessage(request.systemInstruction || request.system_instruction)
                    .concat(geminiMessages(request.contents))
                    .concat(geminiResponseMessages(row.response))
                    .concat(row.error ? [{ role: 'error', parts: [{ kind: 'text', text: stringify(row.error) }] }] : []);
                return { messages: messages, meta: meta([['key', row.key], ['model', row.response && row.response.modelVersion]]) };
            }
            case 'claude-code-session':
                return { messages: claudeCodeEvent(row, rowIndex) };
            case 'codex-session':
                return { messages: codexEvent(row, rowIndex) };
            case 'hf-session-trace':
                return { messages: stsEvent(row, rowIndex) };
        }
        return { messages: [] };
    }

    // --- Validation -----------------------------------------------------

    function estimateTokens(text: string): number {
        // A rough count (about four characters a token for English) - good
        // enough to compare rows and size a batch, not to bill by
        return text ? Math.ceil(text.length / 4) : 0;
    }

    function conversationText(conversation: any): string {
        let text = '';
        const add = function (messages: any[]) {
            messages.forEach(function (m: any) {
                m.parts.forEach(function (p: any) { if (p.text) text += p.text + '\n'; });
            });
        };
        add(conversation.messages || []);
        (conversation.branches || []).forEach(function (b: any) { add(b.messages); });
        return text;
    }

    function checkJsonString(value: any): boolean {
        if (typeof value !== 'string') return false;
        try { JSON.parse(value); return true; } catch { return false; }
    }

    // OpenAI chat fine-tuning rules (also what most other trainers expect)
    function checkChatMessages(messages: any, issue: (severity: string, message: string) => void, options: any) {
        if (!Array.isArray(messages)) { issue('error', '"messages" must be an array'); return; }
        if (messages.length === 0) { issue('error', '"messages" is empty'); return; }
        const callIds: any = {};
        let assistants = 0;
        messages.forEach(function (m: any, i: number) {
            const where = 'messages[' + i + ']';
            if (!isObject(m)) { issue('error', where + ' is not an object'); return; }
            if (typeof m.role !== 'string') { issue('error', where + ' has no "role"'); return; }
            if (!CHAT_ROLES[m.role]) { issue('error', where + ' has unknown role "' + m.role + '"'); return; }
            if (options.claude && m.role !== 'user' && m.role !== 'assistant') {
                issue('error', where + ': only "user" and "assistant" roles are allowed here (put the system prompt in "system")');
            }
            if (m.role === 'assistant') assistants++;
            const hasCalls = Array.isArray(m.tool_calls) && m.tool_calls.length > 0 || isObject(m.function_call);
            const content = m.content;
            const emptyContent = content === undefined || content === null || (typeof content === 'string' && content.trim() === '') ||
                (Array.isArray(content) && content.length === 0);
            if (content !== undefined && content !== null && typeof content !== 'string' && !Array.isArray(content)) {
                issue('error', where + ': "content" must be a string or an array of parts');
            } else if (emptyContent && !(m.role === 'assistant' && hasCalls)) {
                issue('error', where + ' (' + m.role + ') has empty content');
            }
            if (has(m, 'weight')) {
                if (m.role !== 'assistant') issue('error', where + ': "weight" is only allowed on assistant messages');
                else if (m.weight !== 0 && m.weight !== 1) issue('error', where + ': "weight" must be 0 or 1');
            }
            if (Array.isArray(m.tool_calls)) {
                m.tool_calls.forEach(function (call: any, j: number) {
                    const callWhere = where + '.tool_calls[' + j + ']';
                    if (!isObject(call) || !isObject(call.function)) { issue('error', callWhere + ' has no "function"'); return; }
                    if (!isNonEmptyString(call.function.name)) issue('error', callWhere + ' has no function name');
                    if (!checkJsonString(call.function.arguments)) issue('error', callWhere + ': "arguments" must be a JSON-encoded string');
                    if (typeof call.id === 'string') callIds[call.id] = true;
                });
            }
            if (m.role === 'tool') {
                if (!isNonEmptyString(m.tool_call_id)) issue('error', where + ' (tool) has no "tool_call_id"');
                else if (!callIds[m.tool_call_id]) issue('warning', where + ': tool_call_id "' + m.tool_call_id + '" matches no earlier tool call');
            }
        });
        if (options.claude) {
            const turns = messages.filter(function (m: any) { return isObject(m); });
            if (turns.length && turns[0].role !== 'user') issue('error', 'the first message must be from "user"');
            for (let i = 1; i < turns.length; i++) {
                if (turns[i].role === turns[i - 1].role && (turns[i].role === 'user' || turns[i].role === 'assistant')) {
                    issue('warning', 'messages[' + (i - 1) + '] and messages[' + i + '] are both "' + turns[i].role + '" - turns should alternate');
                    break;
                }
            }
        }
        if (options.training) {
            if (assistants === 0) issue('error', 'no assistant message - there is nothing to train on');
            else {
                const last = messages[messages.length - 1];
                if (isObject(last) && last.role !== 'assistant') issue('warning', 'the last message is "' + last.role + '", not "assistant"');
            }
        }
    }

    function sameJson(a: any, b: any): boolean {
        try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
    }

    function validateRow(id: string, row: any, issue: (severity: string, message: string) => void) {
        switch (id) {
            case 'openai-chat':
                checkChatMessages(row.messages, issue, { training: true });
                if (has(row, 'tools') && !Array.isArray(row.tools)) issue('error', '"tools" must be an array');
                break;
            case 'anthropic-messages':
                if (has(row, 'system') && typeof row.system !== 'string' && !Array.isArray(row.system)) issue('error', '"system" must be a string');
                checkChatMessages(row.messages, issue, { training: true, claude: true });
                break;
            case 'openai-preference': {
                if (!isObject(row.input) || !Array.isArray(row.input.messages)) issue('error', '"input.messages" is missing');
                else if (row.input.messages.length === 0) issue('error', '"input.messages" is empty');
                ['preferred_output', 'non_preferred_output'].forEach(function (key) {
                    const out = row[key];
                    if (!Array.isArray(out) || out.length === 0) { issue('error', '"' + key + '" must be a non-empty array of messages'); return; }
                    if (out.length !== 1) issue('warning', '"' + key + '" has ' + out.length + ' messages - only single-turn outputs are trained on');
                    const last = out[out.length - 1];
                    if (!isObject(last) || last.role !== 'assistant') issue('error', '"' + key + '" must end with an assistant message');
                    else if (!isNonEmptyString(last.content) && !Array.isArray(last.content) && !Array.isArray(last.tool_calls)) issue('error', '"' + key + '" has empty content');
                });
                if (sameJson(row.preferred_output, row.non_preferred_output)) issue('warning', 'the preferred and non-preferred outputs are identical');
                break;
            }
            case 'trl-preference':
                ['chosen', 'rejected'].forEach(function (key) {
                    const value = row[key];
                    if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) issue('error', '"' + key + '" is empty');
                });
                if (has(row, 'prompt') && (row.prompt === '' || row.prompt === null)) issue('warning', '"prompt" is empty');
                if (sameJson(row.chosen, row.rejected)) issue('warning', '"chosen" and "rejected" are identical');
                break;
            case 'sharegpt': {
                const turns = row.conversations;
                if (!Array.isArray(turns) || turns.length === 0) { issue('error', '"conversations" is empty'); break; }
                let replies = 0;
                turns.forEach(function (turn: any, i: number) {
                    const where = 'conversations[' + i + ']';
                    if (!isObject(turn)) { issue('error', where + ' is not an object'); return; }
                    if (typeof turn.from !== 'string') { issue('error', where + ' has no "from"'); return; }
                    if (!SHAREGPT_ROLES[turn.from.toLowerCase()]) issue('warning', where + ' has unusual "from" value "' + turn.from + '"');
                    if (SHAREGPT_ROLES[turn.from.toLowerCase()] === 'assistant') replies++;
                    if (typeof turn.value !== 'string' || turn.value.trim() === '') issue('error', where + ' has an empty "value"');
                });
                if (replies === 0) issue('error', 'no gpt / assistant turn - there is nothing to train on');
                break;
            }
            case 'gemini': {
                const contents = row.contents;
                if (!Array.isArray(contents) || contents.length === 0) { issue('error', '"contents" is empty'); break; }
                let modelTurns = 0;
                contents.forEach(function (c: any, i: number) {
                    const where = 'contents[' + i + ']';
                    if (!isObject(c)) { issue('error', where + ' is not an object'); return; }
                    if (c.role !== 'user' && c.role !== 'model') issue('error', where + ': role must be "user" or "model", not "' + c.role + '"');
                    if (c.role === 'model') modelTurns++;
                    if (!Array.isArray(c.parts) || c.parts.length === 0) issue('error', where + ' has no "parts"');
                });
                if (modelTurns === 0) issue('error', 'no "model" turn - there is nothing to train on');
                else if (isObject(contents[contents.length - 1]) && contents[contents.length - 1].role !== 'model') issue('warning', 'the last turn is not from "model"');
                break;
            }
            case 'alpaca':
                if (!isNonEmptyString(row.instruction)) issue('error', '"instruction" is empty');
                if (!isNonEmptyString(has(row, 'output') ? row.output : row.response)) issue('error', '"output" is empty');
                break;
            case 'prompt-completion':
                if (row.prompt === '' || row.prompt === null || row.prompt === undefined) issue('warning', '"prompt" is empty');
                if (row.completion === '' || row.completion === null || row.completion === undefined) issue('error', '"completion" is empty');
                break;
            case 'openai-batch-input':
                if (!isNonEmptyString(row.custom_id)) issue('error', '"custom_id" must be a non-empty string');
                if (row.method !== 'POST') issue('error', '"method" must be "POST"');
                if (typeof row.url !== 'string' || row.url.indexOf('/v1/') !== 0) issue('error', '"url" must be an endpoint path such as "/v1/chat/completions" or "/v1/responses"');
                if (!isObject(row.body)) issue('error', '"body" must be an object');
                else {
                    if (!isNonEmptyString(row.body.model)) issue('error', '"body.model" is missing');
                    if (row.body.stream === true) issue('error', '"body.stream" cannot be true in a batch');
                    if (row.url === '/v1/chat/completions') checkChatMessages(row.body.messages, issue, {});
                }
                break;
            case 'openai-batch-output':
                break;
            case 'anthropic-batch-input':
                if (typeof row.custom_id !== 'string' || !ANTHROPIC_CUSTOM_ID.test(row.custom_id)) issue('error', '"custom_id" must be 1-64 letters, digits, "-" or "_"');
                if (!isObject(row.params)) { issue('error', '"params" must be an object'); break; }
                if (!isNonEmptyString(row.params.model)) issue('error', '"params.model" is missing');
                if (typeof row.params.max_tokens !== 'number') issue('error', '"params.max_tokens" is missing');
                if (row.params.stream === true) issue('error', '"params.stream" cannot be true in a batch');
                if (!Array.isArray(row.params.messages) || row.params.messages.length === 0) issue('error', '"params.messages" is empty');
                else {
                    const first = row.params.messages[0];
                    if (!isObject(first) || first.role !== 'user') issue('warning', 'the first message is not from "user"');
                }
                break;
            case 'anthropic-batch-results':
                break;
            case 'gemini-batch':
                if (!isNonEmptyString(row.key)) issue('error', '"key" must be a non-empty string');
                break;
        }
    }

    // What a batch result line says about how its request went
    function outcome(id: string, row: any): string | null {
        if (id === 'openai-batch-output') {
            const status = row.response && row.response.status_code;
            if (row.error || (typeof status === 'number' && status !== 200)) {
                return 'request failed' + (status ? ' (' + status + ')' : '') + (row.error && row.error.message ? ': ' + row.error.message : '');
            }
            return '';
        }
        if (id === 'anthropic-batch-results') {
            const result = row.result || {};
            if (result.type === 'succeeded') return '';
            const detail = result.error && (result.error.error ? result.error.error.message : result.error.message);
            return 'request ' + result.type + (detail ? ': ' + detail : '');
        }
        if (id === 'gemini-batch' && (has(row, 'response') || has(row, 'error'))) {
            return row.error ? 'request failed: ' + stringify(row.error.message || row.error) : '';
        }
        return null;
    }

    function modelOf(id: string, row: any): any {
        switch (id) {
            case 'openai-batch-input': return row.body && row.body.model;
            case 'openai-batch-output': return row.response && row.response.body && row.response.body.model;
            case 'anthropic-batch-input': return row.params && row.params.model;
            case 'anthropic-batch-results': return row.result && row.result.message && row.result.message.model;
            case 'gemini-batch': return row.response && row.response.modelVersion;
            case 'claude-code-session': return row.message && row.message.model;
            case 'codex-session': return row.type === 'turn_context' && row.payload ? row.payload.model : undefined;
            case 'hf-session-trace': return row.message && row.message.model;
        }
        return undefined;
    }

    function buildReport(id: string, rows: any[], maxIssues?: number): any {
        const limit = maxIssues || 500;
        const format = FORMATS[id];
        const report: any = {
            rows: 0, conversations: 0, messages: 0, maxTurns: 0, roleCounts: {},
            estimatedTokens: 0, maxRowTokens: 0, models: {}, succeeded: 0, failed: 0,
            issues: [], errorCount: 0, warningCount: 0, truncated: false
        };
        if (!format || !Array.isArray(rows)) return report;
        const seenIds: any = {};
        const idKey = id === 'gemini-batch' ? 'key' : 'custom_id';
        const checkIds = /batch/.test(id);
        const batchModels: any = {};
        rows.forEach(function (row: any, index: number) {
            report.rows++;
            const issue = function (severity: string, message: string) {
                if (severity === 'error') report.errorCount++; else report.warningCount++;
                if (report.issues.length < limit) report.issues.push({ row: index, severity: severity, message: message });
                else report.truncated = true;
            };
            if (!matchesFormat(id, row)) {
                // A session file mixes in event lines of kinds we don't draw
                if (format.scope === 'file') return;
                issue('error', 'this row is not in ' + format.label + ' format');
                return;
            }
            const conversation = toConversation(id, row, index);
            const turns = conversation.messages.length + (conversation.branches ? conversation.branches.reduce(function (n: number, b: any) { return n + b.messages.length; }, 0) : 0);
            if (format.scope === 'row') report.conversations++;
            report.messages += turns;
            if (turns > report.maxTurns) report.maxTurns = turns;
            conversation.messages.forEach(function (m: any) { report.roleCounts[m.role] = (report.roleCounts[m.role] || 0) + 1; });
            const tokens = estimateTokens(conversationText(conversation));
            report.estimatedTokens += tokens;
            if (tokens > report.maxRowTokens) report.maxRowTokens = tokens;
            const model = modelOf(id, row);
            if (typeof model === 'string' && model) {
                report.models[model] = (report.models[model] || 0) + 1;
                if (id === 'openai-batch-input') batchModels[model] = true;
            }
            validateRow(id, row, issue);
            const result = outcome(id, row);
            if (result === '') report.succeeded++;
            else if (result) { report.failed++; issue('warning', result); }
            if (checkIds && typeof row[idKey] === 'string') {
                if (has(seenIds, row[idKey]) && /input/.test(id)) {
                    issue('error', idKey + ' "' + row[idKey] + '" is also used on row ' + (seenIds[row[idKey]] + 1) + ' - ids must be unique within a batch');
                } else if (!has(seenIds, row[idKey])) {
                    seenIds[row[idKey]] = index;
                }
            }
        });
        if (format.scope === 'file') report.conversations = report.messages > 0 ? 1 : 0;
        if (id === 'openai-batch-input' && Object.keys(batchModels).length > 1) {
            report.warningCount++;
            report.issues.unshift({ row: -1, severity: 'warning', message: 'requests name ' + Object.keys(batchModels).length + ' different models - an OpenAI batch file must use a single model' });
        }
        return report;
    }

    return {
        FORMATS: FORMATS,
        detectFormat: detectFormat,
        matchesFormat: matchesFormat as any,
        toConversation: toConversation as any,
        buildReport: buildReport as any,
        estimateTokens: estimateTokens
    };
}

export const llmFormats: LlmFormats = createLlmFormats();
