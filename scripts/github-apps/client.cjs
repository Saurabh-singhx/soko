#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');

async function send(socketPath, payload) {
  return new Promise((resolve, reject) => {
    const request = http.request({ socketPath, path: '/v1/execute', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } }, response => {
      let raw = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { raw += chunk; });
      response.on('end', () => {
        try {
          const result = JSON.parse(raw);
          if (response.statusCode !== 200) reject(new Error(result.error || `HTTP ${response.statusCode}`));
          else resolve(result);
        } catch (error) { reject(error); }
      });
    });
    request.on('error', reject);
    request.end(payload);
  });
}

async function main() {
  const socketPath = process.env.SOKO_GITHUB_BROKER_SOCKET;
  if (!socketPath) throw new Error('SOKO_GITHUB_BROKER_SOCKET is required');
  if (process.argv.length !== 3) throw new Error('usage: node client.cjs REQUEST.json');
  const payload = fs.readFileSync(process.argv[2], 'utf8');
  const result = await send(socketPath, payload);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (require.main === module) main().catch(error => { process.stderr.write(`Broker request failed: ${error.message}\n`); process.exitCode = 1; });

module.exports = { send };
