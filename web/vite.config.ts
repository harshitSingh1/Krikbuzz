import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'krikbuzz-offline',
      apply: 'build',
      writeBundle(options) {
        const dir = resolve(options.dir ?? 'dist');
        const shell = [
          '/index.html',
          '/manifest.webmanifest',
          '/krik.svg',
          '/krik-192.png',
          '/krik-512.png',
          ...readdirSync(resolve(dir, 'assets'))
            .filter((name) => /\.(js|css|woff2)$/.test(name))
            .sort()
            .map((name) => '/assets/' + name),
        ];
        const worker = readFileSync(
          resolve(import.meta.dirname, 'sw.js'),
          'utf8',
        );
        const hash = createHash('sha256').update(worker);
        for (const path of shell)
          hash.update(path).update(readFileSync(dir + path));
        const version = hash.digest('hex').slice(0, 20);
        writeFileSync(
          resolve(dir, 'sw.js'),
          "const VERSION='" +
            version +
            "', SHELL=" +
            JSON.stringify(shell) +
            ';\n' +
            worker,
        );
      },
    },
  ],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3100',
      '/ws': { target: 'ws://127.0.0.1:3100', ws: true },
    },
  },
});
