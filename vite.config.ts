import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Serve the Vercel functions in /api during `vite dev`. */
function apiDev(): Plugin {
  return {
    name: 'digisky-api-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        let path = url.pathname;
        if (path === '/theme.css' || path === '/theme.json') {
          url.searchParams.set('format', path.endsWith('.json') ? 'json' : 'css');
          path = '/api/theme';
        }
        if (!path.startsWith('/api/')) return next();
        try {
          const mod = (await server.ssrLoadModule(`${path}.ts`)) as { GET?: (r: Request) => Response | Promise<Response> };
          if (!mod.GET) return next();
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
          const response = await mod.GET(new Request(`http://localhost${path}?${url.searchParams}`, { headers }));
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), apiDev()],
  build: { target: 'es2022', sourcemap: false },
});
