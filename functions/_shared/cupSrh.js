export const CUP_SRH_SERIES_ID = 12921
export const CUP_SRH_ROOT = 'https://simracerhub.com'

const entities = (value = '') => String(value)
  .replace(/&amp;/g, '&').replace(/&#039;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const integer = (value) => value === null || value === undefined || value === '' ? null : Number.parseInt(value, 10)
const numeric = (value) => value === null || value === undefined || value === '' ? null : Number(value)
const values = (value) => Array.isArray(value) ? value : Object.values(value ?? {})
const pendingTrack = 'To Be Determined'
const htmlText = (value = '') => entities(value.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ')).trim()
const isChaseMarker = (schedule) =>
  !String(schedule?.config_id ?? '').trim()
  && /\bchase\b/i.test(String(schedule?.event_name ?? ''))
const displayDriverName = (value) => {
  const name = String(value ?? '').trim()
  if (!name.includes(',')) return name
  const [last, ...rest] = name.split(',')
  return `${rest.join(',').trim()} ${last.trim()}`.trim()
}

export function parseCupRaceIntervals(html) {
  const intervals = new Map()
  const pattern = /\{[^{}]*\brpid:(\d+)[^{}]*\bintv:(-?\d+(?:\.\d+)?)/g
  for (const match of String(html).matchAll(pattern)) {
    const participantId = Number(match[1])
    const interval = Number(match[2])
    if (Number.isFinite(participantId) && Number.isFinite(interval)) intervals.set(participantId, interval)
  }
  return intervals
}

export function parseCupCarNumbers(html) {
  const numbers = new Map()
  const pattern = /\{[^{}]*?\brpid:(\d+),\s*driver_number:(?:"([0-9]{1,6})"|([0-9]{1,6}))(?=\s*[,}])/g
  for (const match of String(html).matchAll(pattern)) numbers.set(Number(match[1]), match[2] ?? match[3])
  return numbers
}

export function applyCupRaceIntervals(event, intervals, carNumbers = new Map()) {
  return {
    ...event,
    results: event.results.map((row) => ({
      ...row,
      finishInterval: intervals.get(row.srhRaceParticipantId) ?? null,
      carNumber: carNumbers.get(row.srhRaceParticipantId) ?? null,
    })),
  }
}

export function discoverCupSeasons(html) {
  const rows = []
  const pattern = /<a[^>]+href=["'][^"']*season_schedule\.php\?season_id=(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi
  for (const match of String(html).matchAll(pattern)) {
    const name = entities(match[2].replace(/<[^>]+>/g, '').trim())
    if (name) rows.push({
      srhSeriesId: CUP_SRH_SERIES_ID,
      srhSeasonId: Number(match[1]),
      id: `srh-${match[1]}`,
      name,
      sourceUrl: `${CUP_SRH_ROOT}/season_schedule.php?season_id=${match[1]}`,
    })
  }
  const scriptPattern = /\{id:(\d+),sname:"((?:\\.|[^"\\])*)"/g
  for (const match of String(html).matchAll(scriptPattern)) {
    let name = match[2]
    try { name = JSON.parse(`"${match[2]}"`) } catch { name = entities(match[2]) }
    rows.push({
      srhSeriesId: CUP_SRH_SERIES_ID,
      srhSeasonId: Number(match[1]),
      id: `srh-${match[1]}`,
      name,
      sourceUrl: `${CUP_SRH_ROOT}/season_schedule.php?season_id=${match[1]}`,
    })
  }
  return [...new Map(rows.map((row) => [row.srhSeasonId, row])).values()]
}

export function parseCupSchedule(html, srhSeasonId) {
  const seasonButton = html.match(/<button[^>]*>([^<]+)<\/button>\s*<ul[^>]*>\s*<ul>\s*<li><a[^>]+href=["']season_schedule\.php\?season_id=(\d+)["']/i)
  const activeSeason = html.match(/gSetActiveSeason\(\d+,\s*(\d+),\s*(\d+)\)/)
  const table = html.match(/<table\b[^>]*\bid=["']sched_table["'][^>]*>([\s\S]*?)<\/table>/i)?.[1]
  const name = htmlText(seasonButton?.[1])
  if (!name || Number(seasonButton?.[2]) !== srhSeasonId || Number(activeSeason?.[1]) !== CUP_SRH_SERIES_ID
    || Number(activeSeason?.[2]) !== srhSeasonId || !table) {
    throw new Error('Unexpected SimRacerHub Cup schedule.')
  }

  const id = `srh-${srhSeasonId}`
  const events = []
  const headings = [...table.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)]
  const timeColumn = headings.findIndex((heading) => htmlText(heading[1].replace(/<br\s*\/?>/gi, ' ')) === 'Race Time')
  let chaseStart = null
  for (const row of table.matchAll(/<tr\b[^>]*\bid=["']sch_(\d+)["'][^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = Array.from(row[2].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), (cell) => cell[1])
    const raceNumber = htmlText(cells[0])
    // SRH leaves the race number blank on Chase markers.
    if (cells.length < 6 || (raceNumber && !/^\d+$/.test(raceNumber))) throw new Error('Unexpected SimRacerHub Cup schedule row.')
    if (!raceNumber) {
      if (/\bchase\b/i.test(htmlText(cells[4]))) chaseStart = events.length
      continue
    }
    const date = htmlText(cells[1])
    const timestamp = Date.parse(`${date} UTC`)
    if (date && !Number.isFinite(timestamp)) throw new Error('Unexpected SimRacerHub Cup race date.')
    const trackLink = cells[4].match(/<a\b[^>]*\bhref=["'][^"']*config_stats\.php\?config_id=\d+[^"']*["'][^>]*>([\s\S]*?)<\/a>/i)
    const eventName = cells[4].match(/<b>([\s\S]*?)<\/b>/i)
    const length = htmlText(cells[5])
    const laps = length.match(/^([\d,]+) Laps?$/i)
    const raceTime = timeColumn >= 0 ? htmlText(cells[timeColumn]).match(/^(1[0-2]|[1-9]):([0-5]\d) (AM|PM)$/i) : null
    // SRH's calendar date timestamp renders as midnight when no start time is set.
    const sourceTime = raceTime && raceTime[0].toUpperCase() !== '12:00 AM'
      ? String(Number(raceTime[1]) % 12 + (raceTime[3].toUpperCase() === 'PM' ? 12 : 0)).padStart(2, '0') + ':' + raceTime[2]
      : null
    events.push({
      id: `${id}-${row[1]}`, srhScheduleId: Number(row[1]), round: events.length + 1,
      raceDate: date ? new Date(timestamp).toISOString().slice(0, 10) : null,
      track: htmlText(trackLink?.[1]) || pendingTrack, trackConfig: '',
      eventName: htmlText(eventName?.[1]) || null, scheduledLaps: laps ? Number(laps[1].replace(/,/g, '')) : null,
      sourceTime, sourceDistance: length && length !== '—' && length !== '-' ? length : null,
      pointsCount: htmlText(cells[2]) === 'No' ? 0 : 1, sessions: [], results: [],
    })
  }
  if (chaseStart !== null) events.forEach((event, index) => { event.sourceChase = Number(index >= chaseStart) })
  return { season: { id, srhSeasonId, name, sourceUrl: `${CUP_SRH_ROOT}/season_schedule.php?season_id=${srhSeasonId}` }, drivers: [], events }
}

export function normalizeCupSeason(payload, requestedSeasonId) {
  const meta = payload?.lss ?? {}
  const srhSeasonId = Number(meta.season_id)
  if (Number(meta.series_id) !== CUP_SRH_SERIES_ID || !Number.isSafeInteger(srhSeasonId) || srhSeasonId <= 0
    || (requestedSeasonId !== undefined && srhSeasonId !== requestedSeasonId)) {
    throw new Error('Unexpected SimRacerHub Cup payload.')
  }
  const seasonId = `srh-${meta.season_id}`
  const drivers = values(payload.rps).map((driver) => ({
    srhDriverId: Number(driver.drid), displayName: displayDriverName(driver.name),
    position: integer(driver.pos2 ?? driver.pos1), points: integer(driver.tpts), starts: integer(driver.starts),
    wins: integer(driver.wins), stageWins: integer(driver.swins), poles: integer(driver.poles),
    top5: integer(driver.t5), top10: integer(driver.t10), lapsLed: integer(driver.led),
  })).filter((driver) => driver.srhDriverId && driver.displayName)
  const driverNames = new Map(drivers.map((driver) => [driver.srhDriverId, driver.displayName]))
  const tracks = payload.tracks ?? {}
  const schedules = values(payload.schedules)
  const chaseMarker = schedules.findIndex(isChaseMarker)
  const competitionSchedules = schedules.filter((schedule) => !isChaseMarker(schedule))
  const events = competitionSchedules.map((schedule, index) => {
    const track = tracks[String(schedule.config_id)] ?? {}
    const sessions = Object.entries(schedule.race_id ?? {}).map(([sessionNumber, raceId], sessionIndex) => ({
      srhRaceId: Number(raceId), sessionNumber: Number(sessionNumber), sortOrder: sessionIndex,
      sessionType: sessionNumber === '0.0' ? 'RACE' : Number(sessionNumber) > -1 ? 'SEGMENT' : 'OTHER',
    }))
    const results = sessions.flatMap((session) => values(schedule.drivers?.[String(session.srhRaceId)]).map((row) => ({
      srhRaceParticipantId: Number(row.race_participant_id), srhRaceId: session.srhRaceId,
      srhDriverId: Number(row.driver_id), driverName: driverNames.get(Number(row.driver_id)) ?? '',
      finishPosition: integer(row.finish_pos), startPosition: integer(row.qualify_pos), lapsCompleted: integer(row.num_laps),
      lapsLed: integer(row.laps_led), incidents: integer(row.incidents), status: row.status ?? null,
      fastestLapTime: integer(row.fastest_lap_time), racePoints: integer(row.race_points), stagePoints: integer(row.stage_points),
      bonusPoints: integer(row.bonus_points), penaltyPoints: integer(row.penalty_points), totalPoints: integer(row.total_points),
      averagePosition: numeric(row.avg_pos), passes: integer(row.passes), qualityPasses: integer(row.quality_passes),
    })).filter((row) => row.srhRaceParticipantId && row.srhDriverId))
    return {
      id: `${seasonId}-${schedule.schedule_id}`, srhScheduleId: Number(schedule.schedule_id), round: index + 1,
      raceDate: schedule.race_date ? new Date(Number(schedule.race_date) * 1000).toISOString().slice(0, 10) : null,
      track: String(track.track_name ?? '').trim() || String(track.name ?? '').trim() || pendingTrack, trackConfig: String(track.config_name ?? '').trim(),
      eventName: schedule.event_name ?? null, scheduledLaps: integer(schedule.race_laps),
      sourceChase: chaseMarker < 0 ? null : Number(index >= chaseMarker),
      pointsCount: schedule.points_count === 'N' ? 0 : 1, sessions, results,
    }
  })
  return { season: { id: seasonId, srhSeasonId: Number(meta.season_id), name: String(meta.season_name), sourceUrl: `${CUP_SRH_ROOT}/season_schedule.php?season_id=${meta.season_id}` }, drivers, events }
}

export function validateCupSeason(normalized) {
  const issues = []
  const eventIds = new Set()
  const participantIds = new Set()
  for (const event of normalized.events) {
    if (eventIds.has(event.srhScheduleId)) issues.push(`Duplicate schedule ${event.srhScheduleId}`)
    eventIds.add(event.srhScheduleId)
    for (const row of event.results) {
      if (participantIds.has(row.srhRaceParticipantId)) issues.push(`Duplicate participant ${row.srhRaceParticipantId}`)
      participantIds.add(row.srhRaceParticipantId)
    }
    const race = event.sessions.find((session) => session.sessionType === 'RACE')
    if (race && !event.results.some((row) => row.srhRaceId === race.srhRaceId && row.finishPosition === 1)) issues.push(`Race ${race.srhRaceId} has no winner`)
  }
  return issues
}
