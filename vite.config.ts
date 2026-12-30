import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const preserveScriptsOnCloudflare: Plugin = {
  name: 'preserve-scripts-on-cloudflare',
  augmentChunkHash() {
    return 'grr-classic-loader-v4'
  },
  renderChunk(code: string) {
    return `/* grr-classic-loader-v4 */\n${code
      .replaceAll('import.meta.resolve', 'null')
      .replaceAll('import.meta.url', 'document.baseURI')}`
  },
  // Split chunks contain ESM syntax. Keep the deferred Cloudflare entry
  // classic, with a versioned, same-origin import and a recoverable error.
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk' || !chunk.isEntry) continue
      this.emitFile({
        type: 'asset',
        fileName: chunk.fileName.replace(/\.js$/, '.start.js'),
        source: `/* grr-classic-loader-v4 */
import("/${chunk.fileName}").catch(() => {
  const root = document.getElementById("root")
  if (!root) return
  const message = document.createElement("p")
  message.className = "state-message"
  message.setAttribute("role", "alert")
  message.textContent = "Grassroots Racing could not load. Check your connection. "
  const retry = document.createElement("a")
  retry.href = location.pathname.startsWith("/admin") ? "/admin" : location.pathname + location.search
  retry.textContent = "Try again"
  message.append(retry)
  root.replaceChildren(message)
})`,
      })
    }
  },
  transformIndexHtml: {
    order: 'post' as const,
    handler(html: string) {
      return html
        .replace(
          /<script type="module" crossorigin src="([^"]+)"><\/script>/g,
          (_, src: string) => '<link rel="modulepreload" href="' + src + '">\n    ' +
            '<script data-cfasync="false" defer src="' + src.replace(/\.js$/, '.start.js') + '"></script>',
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
