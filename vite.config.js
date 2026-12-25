import { defineConfig } from 'vite';
import { createApp } from './server/index.js';

function gameServer() {
  let backend;
  return {
    name: 'stillpoint-game-server',
    apply: (_config, { command, isPreview }) => command === 'serve' && !isPreview,
    async config() {
      backend = createApp();
      await new Promise((resolve, reject) => {
        backend.server.once('error', reject);
        backend.server.listen(0, '127.0.0.1', () => {
          backend.server.off('error', reject);
          resolve();
        });
      });
      backend.server.unref();
      backend.server.on('error', (error) => console.error('Game server error:', error));
      const port = backend.server.address().port;
      return {
        server: {
          proxy: {
            '/api': `http://127.0.0.1:${port}`,
            '/ws': { target: `ws://127.0.0.1:${port}`, ws: true },
          },
        },
      };
    },
    configureServer(vite) {
      vite.httpServer.once('close', () => {
        for (const socket of backend.wss.clients) socket.terminate();
        backend.wss.close();
        backend.server.close();
      });
    },
  };
}

export default defineConfig({
  plugins: [gameServer()],
});
