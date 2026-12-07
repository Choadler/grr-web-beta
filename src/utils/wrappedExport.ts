import type { WrappedRecap, WrappedSlide } from '../services/wrapped'
import { wrappedSlideValue } from '../services/wrapped'

export const formats = { '9:16': [1080, 1920], '1:1': [1350, 1350], '16:9': [1920, 1080] } as const
export type WrappedFormat = keyof typeof formats

const image = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image()
  img.onload = () => resolve(img)
  img.onerror = reject
  if (src.startsWith('https://cdn.discordapp.com/')) img.crossOrigin = 'anonymous'
  img.src = src
})
const accents: Record<string, string> = { grid: '#baf73a', night: '#b3e1ff', track: '#fbde78' }

export async function wrappedPng(recap: WrappedRecap, slide: WrappedSlide | undefined, format: WrappedFormat) {
  const [width, height] = formats[format]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('PNG export is unavailable.')
  const [logo, avatar] = await Promise.all([
    image('/assets/branding/grr-logo.webp').catch(() => null),
    recap.avatar ? image(recap.avatar).catch(() => null) : null,
  ])
  const pad = Math.round(width * .065)
  const accent = accents[recap.config.theme] ?? accents.grid
  const text = (value: string, x: number, y: number, size: number, maxWidth: number, color: string, maxLines = 2) => {
    const setFont = () => { ctx.font = '800 ' + size + 'px Arial, sans-serif' }
    setFont()
    const words = value.split(/\s+/)
    while (words.some((word) => ctx.measureText(word).width > maxWidth) && size > 16) { size -= 2; setFont() }
    const lines: string[] = []
    for (const word of words) {
      const current = lines.at(-1)
      if (current && ctx.measureText(current + ' ' + word).width <= maxWidth) lines[lines.length - 1] += ' ' + word
      else lines.push(word)
    }
    while (lines.length > maxLines && size > 16) {
      return text(value, x, y, size - 4, maxWidth, color, maxLines)
    }
    ctx.fillStyle = color
    lines.slice(0, maxLines).forEach((line, index) => ctx.fillText(line, x, y + index * size * 1.13, maxWidth))
  }
  ctx.fillStyle = '#181d13'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = accent
  ctx.fillRect(0, 0, width, 16)
  if (logo) {
    const ratio = logo.naturalWidth / logo.naturalHeight
    const logoWidth = Math.min(140, height * .105 * ratio)
    ctx.drawImage(logo, pad, Math.min(pad, height * .045), logoWidth, logoWidth / ratio)
  }
  text(recap.year + ' GRR WRAPPED', pad, height * .21, width * .037, width - 2 * pad, accent, 1)
  text(recap.name.toUpperCase(), pad, height * .32, Math.min(width * .068, height * .09), width - 2 * pad - (avatar ? 200 : 0), '#f7f7e9')
  if (avatar) {
    const side = Math.min(avatar.naturalWidth, avatar.naturalHeight)
    ctx.drawImage(avatar, (avatar.naturalWidth - side) / 2, (avatar.naturalHeight - side) / 2, side, side,
      width - pad - 158, height * .205, 158, 158)
  }
  ctx.fillStyle = '#515d3d'
  ctx.fillRect(pad, height * .46, width - 2 * pad, 3)
  if (slide) {
    text(slide.title.toUpperCase(), pad, height * .55, width * .032, width - 2 * pad, '#d7e0ca', 1)
    if (slide.rows?.length) {
      const step = Math.min(height * .095, height * .31 / slide.rows.length)
      const column = width * (width > height ? .36 : .45)
      slide.rows.forEach((entry, index) => {
        const y = height * .615 + index * step
        text(entry.label.toUpperCase(), pad, y, Math.min(width * .026, step * .33), column - 16, '#d7e0ca', 2)
        text(entry.value.toUpperCase(), pad + column, y, Math.min(width * .034, step * .45), width - 2 * pad - column, accent, 1)
        if (entry.detail) text(entry.detail, pad + column, y + step * .35,
          Math.min(width * .018, step * .27), width - 2 * pad - column, '#f7f7e9', 1)
      })
    } else if (slide.bars?.length) {
      text(slide.value.toUpperCase(), pad, height * .63, width * .068, width - 2 * pad, accent, 1)
      const max = Math.max(...slide.bars.map((bar) => bar.value), 1)
      const barStart = pad + width * .24
      const barWidth = width - barStart - pad - width * .16
      const step = Math.min(height * .052, height * .21 / slide.bars.length)
      slide.bars.forEach((bar, index) => {
        const y = height * .70 + index * step
        text(bar.label, pad, y, width * .02, barStart - pad - 16, '#f7f7e9', 1)
        ctx.fillStyle = '#515d3d'
        ctx.fillRect(barStart, y - height * .012, barWidth, height * .009)
        ctx.fillStyle = accent
        ctx.fillRect(barStart, y - height * .012, barWidth * bar.value / max, height * .009)
        text(bar.value.toLocaleString(), barStart + barWidth + 12, y, width * .022, width * .15, '#f7f7e9', 1)
      })
      text(slide.detail, pad, height * .91, width * .018, width - 2 * pad, '#d7e0ca', 1)
    } else {
      text(slide.value.toUpperCase(), pad, height * .65, width * .077, width - 2 * pad, accent)
      text(slide.detail, pad, height * .81, width * .025, width - 2 * pad, '#f7f7e9', 3)
    }
  } else {
    const selected = recap.slides.filter(wrappedSlideValue).sort((a, b) => Number(b.title === 'Championship winner') - Number(a.title === 'Championship winner')).slice(0, 3)
    const horizontal = width > height
    const columns = horizontal ? selected.length : 1
    const block = (width - 2 * pad) / columns
    selected.forEach((item, i) => {
      const x = pad + (horizontal ? i * block : 0)
      const y = height * (.52 + (horizontal ? 0 : .105 * i))
      text((item.rows?.[0]?.label ?? item.title).toUpperCase(), x, y, width * .022, block - 20, '#d7e0ca', 1)
      text(wrappedSlideValue(item).toUpperCase(), x, y + height * .043, width * .046, block - 20, accent, 1)
    })
  }
  text('GRASSROOTSRACING.ORG', pad, height * .95, width * .022, width - 2 * pad, '#f7f7e9', 1)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG export failed.')), 'image/png')
  })
}
