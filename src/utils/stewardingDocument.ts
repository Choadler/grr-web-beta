import type { DecisionDocument } from '../types/gtStewarding'
import { pdfFromJpegs } from './imagePdf'

export const grrMark = '/assets/branding/grr-logo.webp'
export const gtMark = '/assets/certificates/grr-gt-logo.png'
export function documentFields(d: DecisionDocument) {
  return [
    ['No / Driver', [d.carNumber && '#' + d.carNumber, d.driver].filter(Boolean).join(' · ')],
    ['Competitor', d.team || '—'],
    ['Class', d.classLabel],
    ['Time of incident', d.incidentTime],
    ['Session', d.session],
    ['Fact', d.fact],
    ['Infringement', [d.infringement, d.rule].filter(Boolean).join(' · ')],
    ['Decision', d.decision],
    ['Reason', d.reason],
  ]
}
export const eventHeading = (d: DecisionDocument) =>
  'Round ' + d.round + ' · ' + [d.track, d.configuration].filter(Boolean).join(' – ')
export const introduction =
  'The Stewards have considered the following matter and determined the following.'
const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(Error('Could not load an official logo.'))
    image.src = src
  })
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export async function exportDecision(d: DecisionDocument, status: string, format: 'png' | 'pdf') {
  const logos = await Promise.all([loadImage(grrMark), loadImage(gtMark)])
  const w = 1275,
    h = 1650,
    margin = 94,
    pages: HTMLCanvasElement[] = []
  let ctx: CanvasRenderingContext2D,
    y = 0
  const newPage = () => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#151515'
    ctx.textBaseline = 'top'
    ctx.font = '27px Arial'
    pages.push(canvas)
    y = margin
    if (pages.length > 1) {
      ctx.fillText('GT League · Ticket ' + d.ticket, margin, y)
      y += 70
    }
  }
  newPage()
  const draw = (text: string, x: number, max: number, bold = false, center = false) => {
    const font = (bold ? 'bold ' : '') + '27px Arial'
    const line = (value: string) => {
      if (y > h - margin - 40) newPage()
      ctx.font = font
      ctx.textAlign = center ? 'center' : 'left'
      ctx.fillText(value, x, y)
      y += 37
    }
    ctx.font = font
    for (const paragraph of text.split(/\r?\n/)) {
      let buffer = ''
      for (const word of paragraph.split(/\s+/)) {
        if (buffer && ctx.measureText(buffer + ' ' + word).width > max) {
          line(buffer)
          buffer = ''
        }
        for (const char of word) {
          if (ctx.measureText(buffer + char).width > max) {
            line(buffer)
            buffer = ''
          }
          buffer += char
        }
        buffer += ' '
      }
      line(buffer.trimEnd())
    }
  }
  logos.forEach((logo, i) => {
    const scale = Math.min(170 / logo.width, 105 / logo.height)
    ctx.drawImage(logo, i ? w - margin - 170 : margin, y, logo.width * scale, logo.height * scale)
  })
  draw('GRASSROOTS RACING' + (d.sponsor ? ' × ' + d.sponsor : ''), w / 2, w - 600, true, true)
  draw('GT LEAGUE', w / 2, w - 600, true, true)
  y = Math.max(y, 220)
  draw(eventHeading(d), w / 2, w - margin * 2, true, true)
  draw(d.raceDate + ' · ' + d.season, w / 2, w - margin * 2, false, true)
  y += 35
  const field = (label: string, value: string) => {
    if (y > h - margin - 80) newPage()
    const start = y
    draw(label, margin, 235, true)
    const labelBottom = y
    y = start
    const pageCount = pages.length
    draw(value || '—', margin + 265, w - 2 * margin - 265)
    if (pageCount === pages.length) y = Math.max(y, labelBottom)
    y += 14
  }
  field('From', d.from)
  field('To', d.to)
  field('Ticket #', d.ticket)
  field('Issued (UTC)', d.issuedAt.replace('T', ' ').slice(0, 19))
  field('Status', status)
  ctx!.fillRect(margin, y, w - 2 * margin, 2)
  y += 32
  draw(introduction, margin, w - margin * 2)
  y += 28
  for (const [label, value] of documentFields(d)) field(label, value)
  y += 22
  const columns = [1, 2].map((col) => d.stewards.filter((s) => s.column === col))
  for (let i = 0; i < Math.max(...columns.map((c) => c.length)); i++) {
    if (y > h - margin - 125) newPage()
    const start = y
    draw(columns[0][i]?.name ?? '', margin, 490)
    const left = y
    y = start
    draw(columns[1][i]?.name ?? '', w / 2, 490)
    y = Math.max(y, left)
  }
  draw('The Stewards', margin, 600, true)
  const name = ('GT-Round-' + d.round + '-Ticket-' + d.ticket + '-' + status).replace(
    /[^a-zA-Z0-9_-]/g,
    '-',
  )
  const encode = (canvas: HTMLCanvasElement, type: string) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(Error('Document export failed.'))),
        type,
        0.96,
      ),
    )
  if (format === 'pdf') {
    const images = await Promise.all(
      pages.map(async (c) => new Uint8Array(await (await encode(c, 'image/jpeg')).arrayBuffer())),
    )
    download(
      new Blob([pdfFromJpegs(images, w, h, 612, 792)], { type: 'application/pdf' }),
      name + '.pdf',
    )
  } else {
    for (const [i, page] of pages.entries())
      download(
        await encode(page, 'image/png'),
        name + (pages.length > 1 ? '-page-' + (i + 1) : '') + '.png',
      )
  }
}
