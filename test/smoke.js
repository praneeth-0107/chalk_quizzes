// End-to-end smoke test: talks to a running Chalk server exactly like Claude would (over MCP),
// then plays the student and checks grading. Usage: BASE=http://localhost:3000 KEY=ck_... node test/smoke.js
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE = process.env.BASE || 'http://localhost:3000';
const KEY = process.env.KEY;
if (!KEY) { console.error('Set KEY to an MCP key (see the Connect page)'); process.exit(1); }

const client = new Client({ name: 'smoke', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp/${KEY}`)));

const { tools } = await client.listTools();
console.log('tools:', tools.map((t) => t.name).join(', '));

const created = await client.callTool({
  name: 'create_quiz',
  arguments: {
    title: 'Smoke test: Fractions',
    emoji: '🍕',
    publish: true,
    questions: [
      { type: 'multiple_choice', prompt: '1/2 + 1/4 = ?', options: ['3/4', '2/6', '1/6'], correct_option_index: 0, explanation: '2/4 + 1/4' },
      { type: 'true_false', prompt: '2/4 equals 1/2', correct_boolean: true },
      { type: 'short_answer', prompt: 'Simplify 6/8', accepted_answers: ['3/4'] },
    ],
  },
});
const info = JSON.parse(created.content[0].text);
console.log('created:', info.quiz_id, info.share_url);
if (created.isError) throw new Error(created.content[0].text);

const slug = info.share_url.split('/q/')[1];
const pq = await (await fetch(`${BASE}/api/public/quiz/${slug}`)).json();
if (JSON.stringify(pq).includes('"correct"')) throw new Error('answers leaked to students!');
const [a, b, c] = pq.quiz.questions;
const graded = await (await fetch(`${BASE}/api/public/quiz/${slug}/attempt`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'Tester', answers: { [a.id]: 0, [b.id]: false, [c.id]: ' 3/4 ' } }),
})).json();
console.log('graded:', graded.score, '/', graded.maxScore);
if (graded.score !== 2) throw new Error('expected 2/3');

const results = JSON.parse((await client.callTool({ name: 'get_quiz_results', arguments: { quiz_id: info.quiz_id } })).content[0].text);
console.log('results: attempts', results.attempts, 'q2 correct %', results.per_question[1].percentCorrect);
if (results.attempts !== 1 || results.per_question[1].percentCorrect !== 0) throw new Error('bad results');

const bad = await client.callTool({ name: 'create_quiz', arguments: { title: 'x', questions: [{ type: 'multiple_choice', prompt: 'q', options: ['a'] }] } });
if (!bad.isError) throw new Error('validation should fail');
console.log('validation error ok:', bad.content[0].text);

await client.close();
console.log('\nALL GOOD ✔');
