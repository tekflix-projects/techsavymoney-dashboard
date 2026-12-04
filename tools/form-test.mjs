// Tests for the /api/form Pages Function with an in-memory D1 stand-in.
// Run: node tools/form-test.mjs
import { onRequestPost } from '../functions/api/form.js';

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.error('✗', m); } else console.log('✓', m); };

const fakeDB = () => {
  const rows = [];
  return {
    rows,
    prepare(sql) {
      return {
        bind: (...args) => ({ run: async () => { rows.push({ sql, args }); } }),
        run: async () => {},
      };
    },
  };
};
const post = (body, env, type = 'application/x-www-form-urlencoded') =>
  onRequestPost({
    request: new Request('https://x/api/form', {
      method: 'POST',
      headers: { 'content-type': type },
      body: typeof body === 'string' ? body : new URLSearchParams(body).toString(),
    }),
    env,
  });

const env = { DB: fakeDB() };
let r = await post({ 'form-name': 'updates', email: 'a@b.co', 'bot-field': '' }, env);
ok(r.status === 200 && env.DB.rows.length === 1, 'email signup stored');
ok(env.DB.rows[0].args[0] === 'updates' && env.DB.rows[0].args[1] === 'a@b.co', 'form + email columns');

r = await post({ 'form-name': 'feedback', message: 'love it', email: '(not provided)', page: '/runway.html', type: 'Feedback' }, env);
ok(r.status === 200 && env.DB.rows[1].args[1] === null, 'feedback without email stored, email null');
ok(JSON.parse(env.DB.rows[1].args[2]).page === '/runway.html', 'feedback keeps page');

r = await post({ 'form-name': 'feedback', message: 'x', income: '9999' }, env);
ok(!JSON.parse(env.DB.rows[2].args[2]).income, 'unknown fields are never stored');

const before = env.DB.rows.length;
r = await post({ 'form-name': 'updates', email: 'bot@x.co', 'bot-field': 'spam' }, env);
ok(r.status === 200 && env.DB.rows.length === before, 'honeypot: fake success, nothing stored');

ok((await post({ 'form-name': 'nope', email: 'a@b.co' }, env)).status === 400, 'unknown form rejected');
ok((await post({ 'form-name': 'updates', email: 'not-an-email' }, env)).status === 400, 'bad email rejected');
ok((await post({ 'form-name': 'updates' }, env)).status === 400, 'signup needs email');
ok((await post({ 'form-name': 'feedback', message: '' }, env)).status === 400, 'feedback needs message');
ok((await post('x'.repeat(20000), env)).status === 400, 'oversized body rejected');
ok((await post(JSON.stringify({ 'form-name': 'invest-updates', email: 'j@k.io' }), env, 'application/json')).status === 200, 'JSON body accepted');
ok((await post({ 'form-name': 'updates', email: 'a@b.co' }, {})).status === 500, 'missing DB binding → clear 500');

console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
