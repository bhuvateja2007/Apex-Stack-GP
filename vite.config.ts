import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import { isStaticOrInternalAssetPath, parseAppRoute } from './src/game/routeSystem.ts';
import { AuthoritativeMultiplayerServer } from './src/server/multiplayerBackend.ts';
import { ensurePwaPublicAssets } from './src/server/pwaAssets.ts';

const rootDir =
  typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  ensurePwaPublicAssets(rootDir);
  const mpServer = new AuthoritativeMultiplayerServer(rootDir);

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'apex-stack-gp-multiplayer-backend',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            mpServer.handleRequest(req, res, () => {
              const rawUrl = req.url || '/';
              const pathname = rawUrl.split('?')[0];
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
        },
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            mpServer.handleRequest(req, res, () => {
              const rawUrl = req.url || '/';
              const pathname = rawUrl.split('?')[0];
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
        },
      },
      // Copies src/assets into dist/ and emits dist/404.html so Vercel serves
      // the custom React 404 page with an actual HTTP 404 status code.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          const indexHtmlPath = path.resolve(distDir, 'index.html');
          const notFoundHtmlPath = path.resolve(distDir, '404.html');
          if (fs.existsSync(indexHtmlPath)) {
            fs.copyFileSync(indexHtmlPath, notFoundHtmlPath);
          }
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 900,
    },
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
