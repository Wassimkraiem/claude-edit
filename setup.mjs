#!/usr/bin/env node
// One-time setup on a new computer: node setup.mjs
// Checks Node, Python and ffmpeg, installs the two Python packages and the render browser, and makes this folder a
// Claude skill (~/.claude/skills/claude-edit). Safe to run again: it only adds what is missing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url)), win = process.platform === 'win32', mac = process.platform === 'darwin';
const run = (cmd, args, show) => spawnSync(cmd, args, { stdio: show ? 'inherit' : 'pipe', encoding: 'utf8', shell: false });
const ok = m => console.log('  ok       ' + m), todo = [];
const how = { python: win ? 'winget install Python.Python.3.12' : mac ? 'brew install python' : 'sudo apt install python3 python3-pip',
  ffmpeg: win ? 'winget install Gyan.FFmpeg' : mac ? 'brew install ffmpeg' : 'sudo apt install ffmpeg' };

console.log('claude-edit setup\n');
if (+process.versions.node.split('.')[0] < 18) todo.push('Node 18 or newer (this is ' + process.version + '): https://nodejs.org');
else ok('Node ' + process.version);

const py = win ? 'python' : 'python3';
if (run(py, ['--version']).status !== 0) todo.push('Python 3.10 or newer:  ' + how.python);
else {
  ok(run(py, ['--version']).stdout.trim());
  for (const [mod, pkg, why] of [['playwright', 'playwright', 'the render'], ['faster_whisper', 'faster-whisper', 'word timings']]) {
    if (run(py, ['-c', 'import ' + mod]).status === 0) { ok(pkg); continue; }
    console.log('  adding   ' + pkg + ' (' + why + ')…');
    if (run(py, ['-m', 'pip', 'install', '--user', pkg], true).status !== 0) todo.push(`${py} -m pip install ${pkg}`);
  }
  console.log('  checking the render browser…');
  if (run(py, ['-m', 'playwright', 'install', 'chromium'], true).status !== 0) todo.push(`${py} -m playwright install chromium`); else ok('render browser');
}
if (run('ffmpeg', ['-version']).status !== 0) todo.push('ffmpeg:  ' + how.ffmpeg); else ok('ffmpeg');

const skills = path.join(os.homedir(), '.claude', 'skills'), link = path.join(skills, 'claude-edit');
if (path.resolve(HERE) === path.resolve(link) || fs.existsSync(path.join(link, 'SKILL.md'))) ok('skill at ' + link);
else { try { fs.mkdirSync(skills, { recursive: true }); fs.symlinkSync(HERE, link, 'junction'); ok('skill linked: ' + link); }
  catch (e) { todo.push(`Copy this folder to ${link} (linking failed: ${e.code || e.message})`); } }

if (todo.length) { console.log('\nStill to do, then run this again:\n' + todo.map(t => '  - ' + t).join('\n')); process.exit(1); }
console.log('\nReady. Open Claude in any folder and say:  Edit this video: <path to your recording>');
