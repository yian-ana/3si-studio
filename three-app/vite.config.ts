import { readFile } from 'node:fs/promises';
import { defineConfig, type PreviewServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';

// Vite serves /3d/ independently of the desktop backend. Expose only the shared font assets.
function serveStudioFonts(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((req, res, next) => {
    const pathname = req.url?.split('?')[0] ?? '';
    const css = pathname === '/studio-fonts.css';
    if (!css && !/^\/(?:3d\/)?fonts\/BaiWuchangKeke-(Thin|Regular|Bold)\.ttf$/.test(pathname)) return next();
    const file = new URL('../public' + pathname.replace(/^\/3d\//, '/'), import.meta.url);
    readFile(file).then(bytes => {
      res.setHeader('Content-Type', css ? 'text/css; charset=utf-8' : 'font/ttf');
      res.end(bytes);
    }, next);
  });
}

export default defineConfig({
  base: '/3d/',
  plugins: [react(), {
    name: 'studio-fonts',
    configureServer: serveStudioFonts,
    configurePreviewServer: serveStudioFonts,
  }],
  build: {
    sourcemap: false,
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
});
