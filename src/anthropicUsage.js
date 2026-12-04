// Reads account-wide usage (5-hour + weekly limits) from Anthropic using the login Claude Code
// already saved on this PC. Read-only: it never refreshes or rewrites the login (Claude Code owns
// that), and the token is only ever sent to api.anthropic.com.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fromOAuthUsage } = require('./usage');

const CREDENTIALS = path.join(os.homedir(), '.claude', '.credentials.json');
const ENDPOINT = 'https://api.anthropic.com/api/oauth/usage';

function readToken() {
  let creds;
  try { creds = JSON.parse(fs.readFileSync(CREDENTIALS, 'utf8')); } catch { throw new Error('no Claude Code login found'); }
  const o = creds && creds.claudeAiOauth;
  if (!o || !o.accessToken) throw new Error('no Claude Code login found');
  if (o.expiresAt && o.expiresAt < Date.now()) throw new Error('Claude login expired, open Claude Code to renew it');
  return o.accessToken;
}

async function fetchUsage() {
  const token = readToken();
  const r = await fetch(ENDPOINT, {
    headers: { authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20', 'content-type': 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (r.status === 401) throw new Error('Claude login expired, open Claude Code to renew it');
  if (!r.ok) throw new Error(`usage request failed (HTTP ${r.status})`);
  const parsed = fromOAuthUsage(await r.json());
  if (!parsed) throw new Error('usage response not recognised');
  return parsed;
}

module.exports = { fetchUsage };
