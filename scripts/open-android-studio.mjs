#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const project = resolve(process.cwd(), 'android');
const launch = process.platform === 'darwin'
  ? { command: 'open', args: ['-a', 'Android Studio', project] }
  : process.platform === 'win32'
    ? { command: 'studio64.exe', args: [project] }
    : { command: 'studio', args: [project] };

const child = spawn(launch.command, launch.args, { stdio: 'inherit', shell: false });
child.on('error', (error) => {
  console.error(`Could not launch Android Studio (${error.message}). Open the android/ folder from Android Studio manually.`);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  if (code !== null && code !== 0) process.exitCode = code;
});
