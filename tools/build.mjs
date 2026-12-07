import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.');
const out = path.join(root, 'dist', 'app.js');

await build({
  entryPoints: [path.join(root, 'src', 'main.js')],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  loader: { '.json': 'json' },
  outfile: out,
  logLevel: 'info',
});

const app = fs.readFileSync(out, 'utf8');
const tpl = fs.readFileSync(path.join(root, 'src', 'index.template.html'), 'utf8');
// 用函数形式替换，避免 $ 特殊序列被解释
const html = tpl.replace('/*__APP__*/', () => app);
const dest = path.join(root, '广西3D旅行导览地图.html');
fs.writeFileSync(dest, html, 'utf8');
console.log('built:', dest, (html.length / 1024 / 1024).toFixed(2) + ' MB');
