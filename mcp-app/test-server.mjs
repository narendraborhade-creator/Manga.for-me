import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kuroneko-mcp-test-'));

const transport = new StdioClientTransport({
  command: 'node',
  args: [path.join(__dirname, 'server.mjs'), `--data_dir=${tmpDataDir}`],
});

const client = new Client({ name: 'test-client', version: '1.0.0' }, {});
await client.connect(transport);

const resources = await client.listResources();
assert.ok(resources.resources.some((r) => r.uri === 'ui://kuroneko/app.html'), 'ui://kuroneko/app.html resource registered');

const appRes = await client.readResource({ uri: 'ui://kuroneko/app.html' });
assert.equal(appRes.contents[0].mimeType, 'text/html;profile=mcp-app');
assert.ok(appRes.contents[0].text.includes('<div id="root"></div>'), 'Bundled HTML contains root mount');
assert.ok(Buffer.byteLength(appRes.contents[0].text, 'utf8') < 10 * 1024 * 1024, 'Singlefile HTML under 10 MiB');

const tools = await client.listTools();
const openTool = tools.tools.find((t) => t.name === 'open_kuroneko');
assert.ok(openTool, 'open_kuroneko tool listed');
assert.equal(openTool._meta?.ui?.resourceUri, 'ui://kuroneko/app.html');
assert.ok(openTool._meta?.['com.google.antigravity/ui']?.entrypoints?.length === 2, 'aux_pane & global entrypoints configured');

const openResult = await client.callTool({ name: 'open_kuroneko', arguments: {} });
assert.ok(openResult.structuredContent?.items?.length > 0, 'open_kuroneko{} returns live catalog items');

const saveResult = await client.callTool({
  name: 'app_save_state',
  arguments: {
    action: 'toggle_bookmark',
    manga: { id: 'test:1', title: 'Solo Leveling', latestChapter: '200' },
  },
});
assert.ok(saveResult.structuredContent?.bookmarks?.['test:1'], 'bookmark persisted cleanly');
assert.ok(fs.existsSync(path.join(tmpDataDir, 'library-state.json')), 'state written to --data_dir');

await client.close();
fs.rmSync(tmpDataDir, { recursive: true, force: true });
console.log('KuroNeko MCP App protocol & live integration tests passed!');
