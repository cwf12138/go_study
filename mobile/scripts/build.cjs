const fs = require('node:fs'), path = require('node:path');
if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Android 构建需要 Node.js 22+；不会修改电脑上的 Go 环境。');
const root = path.resolve(__dirname, '..'), assets = path.resolve(root, '../internal/httpapi/assets'), out = path.join(root, 'www');
// Only this generated directory is cleaned; refuse links or an unexpected target.
if(path.dirname(out)!==root||path.relative(root,out)!=='www')throw Error('生成目录越界');
if(fs.existsSync(out)){if(fs.lstatSync(out).isSymbolicLink()||!fs.realpathSync(out).startsWith(fs.realpathSync(root)+path.sep))throw Error('生成目录必须位于 mobile/ 内且不能是链接');fs.rmSync(out,{recursive:true,force:true});}
fs.mkdirSync(path.join(out, 'static'), { recursive: true });
// Public frontend assets only; never package data/, .env or signing credentials.
fs.cpSync(assets, path.join(out, 'static'), { recursive: true, filter: source => {if(fs.lstatSync(source).isSymbolicLink())throw Error('公开资源不能包含符号链接');return !['index.html','subscriptions.css','subscriptions.js','subscriptions-core.js'].includes(path.relative(assets,source)) && !/[/\\](?:\.env[^/\\]*|data|node_modules|\.git|\.local)(?:[/\\]|$)/.test(source)&&!/[.](?:jks|keystore|pem|key)$/i.test(source);} });
// Shared templates mark features that are only available in the web app.
function mobileHTML(name) {
  return fs.readFileSync(path.join(assets, name), 'utf8')
    .replace(/<!-- web-only -->[\s\S]*?<!-- \/web-only -->/g, '')
    .replace(/<!-- android-only\s+([\s\S]*?)\s+\/android-only -->/g, '$1');
}
let html = mobileHTML('index.html');
html = html.replace(/type="email"/g, 'type="email" inputmode="email" autocapitalize="none" autocorrect="off" spellcheck="false"');
html = html.replace('支持多选，单个文件最多 32 MiB', '支持多选，手机单个文件最多 8 MiB');
html = html.replace('<head>', '<head>\n    <script src="/mobile-bridge.js"></script>');
const stylesheets = ['mobile.css', 'mobile-product.css', 'mobile-auth.css', 'mobile-today.css', 'mobile-commute.css', 'mobile-malls.css', 'mobile-theme.css', 'mobile-place-book.css'];
html = html.replace('</head>', stylesheets.map(name => `    <link rel="stylesheet" href="/${name}">`).join('\n') + '\n  </head>');
html = html.replace('width=device-width, initial-scale=1', 'width=device-width, initial-scale=1, viewport-fit=cover');
html = html.replace(/<script src="([^"]+)" defer><\/script>/g, '<script type="text/daynest-deferred" data-mobile-src="$1"></script>');
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, 'static', 'offline-reader.html'), mobileHTML('offline-reader.html'));
for (const name of stylesheets) fs.copyFileSync(path.join(root, 'src', name), path.join(out, name));
fs.copyFileSync(path.join(root,'src','word-examples.js'),path.join(out,'static','word-examples.js'));
// Keep the Android motion preset consistent across modules without changing web styles.
const staticDir = path.join(out, 'static');
const sharedStyles = fs.readdirSync(staticDir).filter(name => name.endsWith('.css')).map(name => path.join(staticDir, name));
for (const file of [...sharedStyles, ...stylesheets.map(name => path.join(out, name))]) {
  const css = fs.readFileSync(file, 'utf8');
  const mobileCSS = css.replace(/@media\s*\(prefers-reduced-motion:\s*(reduce|no-preference)\)(?=\s*\{)/g,
    (_, preference) => preference === 'reduce' ? '@media not all' : '@media all');
  if (mobileCSS !== css) fs.writeFileSync(file, mobileCSS);
}
require('esbuild').buildSync({ entryPoints: [path.join(root, 'src/native-entry.js')], outfile: path.join(out, 'mobile-bridge.js'), bundle: true, format: 'iife', target: 'es2022', platform: 'browser', sourcemap: false, legalComments: 'eof' });
const meta=require('./build-info.cjs').metadata(path.dirname(root),out,JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')));
fs.writeFileSync(path.join(out,'client-build.json'),JSON.stringify(meta,null,2)+'\n');
console.log('Android web bundle ready: mobile/www (no user data included).');
