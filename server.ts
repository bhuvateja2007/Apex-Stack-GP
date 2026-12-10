import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { isStaticOrInternalAssetPath, parseAppRoute } from './src/game/routeSystem';
import { AuthoritativeMultiplayerServer } from './src/server/multiplayerBackend';
import { ensurePwaPublicAssets } from './src/server/pwaAssets';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  ensurePwaPublicAssets(__dirname);
  const app = express();
  const mpServer = new AuthoritativeMultiplayerServer(__dirname);

  app.use((req, res, next) => {
    mpServer.handleRequest(req, res, () => {
      const pathname = (req.url || '/').split('?')[0];
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            code: 'API_NOT_FOUND',
            status: 404,
            error: 'API endpoint not found.',
          })
        );
        return;
      }
      if (!isStaticOrInternalAssetPath(pathname) && !parseAppRoute(pathname).isValid) {
        res.statusCode = 404;
        const origWriteHead = res.writeHead.bind(res);
        res.writeHead = ((
          statusCode: number,
          ...rest: Parameters<typeof origWriteHead> extends [number, ...infer R] ? R : never
        ) => {
          const finalStatus = statusCode === 200 ? 404 : statusCode;
          res.statusCode = finalStatus;
          return (origWriteHead as (...args: unknown[]) => unknown)(
            finalStatus,
            ...rest
          ) as ReturnType<typeof origWriteHead>;
        }) as typeof res.writeHead;
      }
      next();
    });
  });

  const distPath = path.resolve(__dirname, 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      const parsed = parseAppRoute(req.path);
      res.status(parsed.isValid ? 200 : 404).sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Apex Stack GP server running on http://0.0.0.0:${port}`);
  });
}

startServer();
