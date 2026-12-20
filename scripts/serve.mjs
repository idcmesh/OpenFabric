import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const port = Number(process.env.PORT ?? 4175);
createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (!['/', '/index.html', '/gpu-fabric-planner/', '/gpu-fabric-planner/index.html'].includes(path)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(readFileSync('dist/site/index.html'));
}).listen(port, '127.0.0.1', () => console.log('GPU Fabric Planner · http://127.0.0.1:' + port + '/'));
