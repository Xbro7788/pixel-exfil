/* 像素撤离 · 本地静态服务器（零依赖）
 * 用法：node serve.js [端口]
 * 手机和电脑连同一个 Wi-Fi 后，用手机浏览器打开下面打印的局域网地址。 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = __dirname;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer(function (req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed');
  let rel;
  try { rel = decodeURIComponent(req.url.split('?')[0].split('#')[0]); } catch (e) { return send(res, 400, 'Bad Request'); }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (file !== ROOT && file.indexOf(ROOT + path.sep) !== 0) return send(res, 403, 'Forbidden');
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) {
      if (rel === '/favicon.ico') return send(res, 204, '');
      return send(res, 404, '404 Not Found: ' + rel);
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-store'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
});

// 局域网地址：192.168.* 排前面，其余按原顺序
function lanAddresses() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name in ifs) {
    const list = ifs[name] || [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out.sort(function (x, y) { return (y.indexOf('192.168.') === 0 ? 1 : 0) - (x.indexOf('192.168.') === 0 ? 1 : 0); });
}

let port = Number(process.argv[2] || process.env.PORT) || 8766;
const first = port;
let tries = 0;

server.on('error', function (e) {
  if (e.code === 'EADDRINUSE' && tries < 20) { tries++; port++; server.listen(port, '0.0.0.0'); return; }
  console.error('启动失败：' + e.message);
  process.exit(1);
});

server.on('listening', function () {
  console.log('');
  console.log('  像素撤离 · 本地服务器已启动');
  console.log('');
  console.log('  这台电脑：  http://localhost:' + port + '/');
  const lan = lanAddresses();
  if (lan.length) {
    for (let i = 0; i < lan.length; i++) console.log('  手机访问：  http://' + lan[i] + ':' + port + '/');
    console.log('');
    console.log('  手机要和电脑连同一个 Wi-Fi。首次运行如果弹出防火墙提示，请点“允许”。');
  } else {
    console.log('  没有找到局域网地址，手机暂时访问不了。');
  }
  if (port !== first) console.log('  端口 ' + first + ' 被占用，已改用 ' + port + '。');
  console.log('');
  console.log('  按 Ctrl+C 停止');
});

server.listen(port, '0.0.0.0');
