import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthoritativeMultiplayerServer } from '../src/server/multiplayerBackend';

/**
 * Singleton AuthoritativeMultiplayerServer instance reused across warm
 * Vercel Node.js Serverless Function invocations.
 */
const globalForMp = globalThis as unknown as {
  __apexMpServer?: AuthoritativeMultiplayerServer;
};

function getMultiplayerServer(): AuthoritativeMultiplayerServer {
  if (!globalForMp.__apexMpServer) {
    globalForMp.__apexMpServer = new AuthoritativeMultiplayerServer(process.cwd());
  }
  return globalForMp.__apexMpServer;
}

/**
 * Normalizes Vercel's `/api/mp/:path* -> /api/mp?__mp_path=:path*` rewrite
 * back into `/api/mp/<subpath>?<remaining-query>` while leaving direct
 * `/api/mp/<subpath>` requests intact.
 */
export function normalizeVercelMultiplayerUrl(rawUrl: string | undefined): string {
  if (!rawUrl) return '/api/mp';
  const parsed = new URL(rawUrl, 'http://localhost');
  const rewrittenPath = parsed.searchParams.get('__mp_path');

  if (rewrittenPath !== null) {
    parsed.searchParams.delete('__mp_path');
    const cleanSubpath = rewrittenPath
      .replace(/^\/+/, '')
      .replace(/\/+/g, '/')
      .replace(/\.\./g, '');
    if (parsed.pathname === '/api/mp' || parsed.pathname === '/api/mp/') {
      parsed.pathname = cleanSubpath ? `/api/mp/${cleanSubpath}` : '/api/mp';
    }
  }

  const query = parsed.searchParams.toString();
  return query ? `${parsed.pathname}?${query}` : parsed.pathname;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.url && req.url.includes('__mp_invalid_api=')) {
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
  req.url = normalizeVercelMultiplayerUrl(req.url);
  const server = getMultiplayerServer();
  await server.handleRequest(req, res, () => {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        code: 'ENDPOINT_NOT_FOUND',
        status: 404,
        error: 'Multiplayer endpoint not found.',
      })
    );
  });
}
