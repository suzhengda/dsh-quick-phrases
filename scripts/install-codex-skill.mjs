import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(root, 'bin', 'quick-phrases.mjs').replaceAll('\\', '/');
const templatePath = path.join(root, 'integrations', 'codex', 'SKILL.md');
const targetDir = path.join(homedir(), '.agents', 'skills', 'quick-phrases');
const targetPath = path.join(targetDir, 'SKILL.md');

const template = await readFile(templatePath, 'utf8');
await mkdir(targetDir, { recursive: true });
await writeFile(targetPath, template.replaceAll('{{CLI_PATH}}', cliPath), 'utf8');
console.log(targetPath);
