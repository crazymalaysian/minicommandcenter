// Fire a JSON POST at the hub; resolves no matter what, within timeoutMs.
const http = require('node:http');

function post(pathname, body, timeoutMs = 500) {
  return new Promise(resolve => {
    const done = () => resolve();
    const timer = setTimeout(done, timeoutMs);
    try {
      const req = http.request({
        host: '127.0.0.1', port: Number(process.env.HUB_PORT) || 7777, path: pathname, method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      }, res => { res.resume(); res.on('end', () => { clearTimeout(timer); done(); }); });
      req.on('error', () => { clearTimeout(timer); done(); });
      req.setTimeout(timeoutMs, () => req.destroy());
      req.end(body);
    } catch { clearTimeout(timer); done(); }
  });
}

function readStdin(timeoutMs = 1000) {
  return new Promise(resolve => {
    let data = '';
    const t = setTimeout(() => resolve(data.replace(/^﻿/, '')), timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', c => { data += c; });
    process.stdin.on('end', () => { clearTimeout(t); resolve(data.replace(/^﻿/, '')); }); // strip BOM (PowerShell pipes)
    process.stdin.on('error', () => { clearTimeout(t); resolve(data); });
  });
}

module.exports = { post, readStdin };
