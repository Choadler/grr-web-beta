import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const preserveScriptsOnCloudflare = {
  name: 'preserve-scripts-on-cloudflare',
  augmentChunkHash() {
    return 'grr-classic-loader-v4'
  },
  renderChunk(code: string) {
    return `/* grr-classic-loader-v4 */\n${code
      .replaceAll('import.meta.resolve', 'null')
      .replaceAll('import.meta.url', 'document.baseURI')}`
  },
  transformIndexHtml: {
    order: 'post' as const,
    handler(html: string) {
      return html
        .replace(
          /<script type="module" crossorigin src="([^"]+)"><\/script>/g,
          '<script data-cfasync="false" defer src="$1"></script>',
        )
        .replace(
          /<link rel="stylesheet" crossorigin href="([^"]+)">/g,
          '<link rel="stylesheet" href="$1">',
        )
    },
  },
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')
  if (command === 'build' && !env.VITE_TURNSTILE_SITE_KEY?.trim()) {
    throw new Error('VITE_TURNSTILE_SITE_KEY is required for production builds. Set the public Turnstile site key in the build environment or .env.local before deploying.')
  }
  return {
    plugins: [react(), preserveScriptsOnCloudflare],
    build: { modulePreload: false },
  }
})
