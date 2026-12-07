const labels = { cup: 'Cup Series', gt: 'GT League', indycar: 'IndyCar' }
const group = (rows, key) => {
  const result = new Map()
  for (const row of rows) {
    const id = key(row)
    if (!result.has(id)) result.set(id, [])
    result.get(id).push(row)
  }
  return result
}
const format = (value) => value.toLocaleString('en-US')
const slide = (title, value, detail, league, bars) => ({ title, value: String(value), detail, league, bars })
const table = (title, detail, rows, league) => ({ ...slide(title, '', detail, league), rows })
const count = (value, noun) => format(value) + ' ' + noun + (value === 1 ? '' : 's')
const knownLaps = (rows) => rows.length && rows.every((row) => Number.isInteger(row.laps) && row.laps >= 0)
const sumLaps = (rows) => rows.reduce((sum, row) => sum + row.laps, 0)
const trackCount = (rows) => new Set(rows.map((row) => row.track?.trim().toLowerCase()).filter(Boolean)).size
const leagueBars = (rows, measure) => [...group(rows, (row) => row.league)]
  .map(([league, entries]) => ({ label: labels[league], value: measure(entries) }))
  .sort((a, b) => b.value - a.value)
const classifications = /^(?:dns|did not start|did not grid|not started|did not qualify|dnq|no start|withdrawn)$/i
const disqualified = /^(?:dq(?:\/scoring invalidated)?|dsq|disqualified|disqualification)$/i
const status = (row) => String(row.status ?? '').trim()
const cohort = (row) => JSON.stringify([row.league, row.season, row.classKey ?? ''])
const label = (row) => [labels[row.league], row.seasonName, row.className || row.classKey].filter(Boolean).join(' · ')
const raceKey = (row) => JSON.stringify([row.league, row.event])
const position = (row) => Number.isInteger(row.finish) && row.finish > 0 && !disqualified.test(status(row))
const eligibleStart = (row) => !classifications.test(status(row)) && (position(row) || row.laps > 0)
const within = (rows, start, end) => rows.filter((row) => row.date >= start && row.date <= end)

export function priorDate(date) {
  const [year, month, day] = date.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate()
  return [year - 1, String(month).padStart(2, '0'), String(Math.min(day, lastDay)).padStart(2, '0')].join('-')
}

export function standings(entries) {
  const ranks = new Map()
  const ordered = entries.filter((entry) => Number.isFinite(entry.value)).sort((a, b) => b.value - a.value)
  for (let start = 0; start < ordered.length;) {
    let end = start + 1
    while (end < ordered.length && ordered[end].value === ordered[start].value) end++
    const size = ordered.length
    const top = size >= 20 ? [1, 5, 10, 25, 50].find((cut) => end * 100 <= cut * size) : undefined
    for (const entry of ordered.slice(start, end)) ranks.set(entry.id, {
      rank: start + 1, size, top, tied: end - start > 1, positive: entry.value > 0 && end * 2 <= size,
    })
    start = end
  }
  return ranks
}

export function rivalries(rows, minimum = 5) {
  const pairs = new Map()
  for (const entries of group(rows.filter(position), (row) => JSON.stringify([raceKey(row), cohort(row)])).values()) {
    entries.sort((a, b) => a.driver.localeCompare(b.driver))
    for (const [i, a] of entries.entries()) {
      for (const b of entries.slice(i + 1)) {
        // Only compare drivers in the same race and class, then pool those
        // encounters across the year's seasons within the same league.
        const key = JSON.stringify([a.league, a.driver, b.driver])
        if (!pairs.has(key)) pairs.set(key, { a, b, races: 0, close: 0, gap: 0, winsA: 0, winsB: 0 })
        const pair = pairs.get(key)
        const gap = Math.abs(a.finish - b.finish)
        pair.races++
        pair.gap += gap
        pair.close += Number(gap <= 2)
        pair.winsA += Number(a.finish < b.finish)
        pair.winsB += Number(b.finish < a.finish)
      }
    }
  }
  const byDriver = new Map()
  for (const pair of pairs.values()) {
    for (const [self, other, wins, losses] of [[pair.a, pair.b, pair.winsA, pair.winsB], [pair.b, pair.a, pair.winsB, pair.winsA]]) {
      if (!byDriver.has(self.driver)) byDriver.set(self.driver, [])
      byDriver.get(self.driver).push({
        other, league: self.league, races: pair.races, close: pair.close, gap: pair.gap, wins, losses,
      })
    }
  }
  const qualified = (rival) => rival.races >= minimum && rival.close > 0
  return new Map([...byDriver].map(([driver, entries]) => {
    const combined = [...group(entries, (rival) => rival.other.driver).values()].map((meetings) => ({
      other: meetings[0].other, leagues: meetings.map((meeting) => meeting.league),
      races: sum(meetings, 'races'), close: sum(meetings, 'close'), gap: sum(meetings, 'gap'),
      wins: sum(meetings, 'wins'), losses: sum(meetings, 'losses'),
    }))
    return [driver, {
      overall: combined.filter(qualified).sort(rankRivals)[0],
      leagues: [...group(entries.filter(qualified), (rival) => rival.league).values()]
        .flatMap((league) => league.sort(rankRivals).slice(0, 2)),
    }]
  }).filter(([, rivals]) => rivals.overall))
}

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0)
const rankRivals = (a, b) =>
  b.close - a.close || b.races - a.races || a.gap / a.races - b.gap / b.races ||
  a.other.driver.localeCompare(b.other.driver)

function headToHead(rival) {
  const ties = rival.races - rival.wins - rival.losses
  return rival.wins + ' ahead, ' + rival.losses + ' behind' + (ties ? ', ' + ties + ' tied' : '')
}

function annualResults(entries) {
  return [...group(entries.filter((row) => position(row) && (row.league !== 'gt' || row.classKey)), (row) => row.league)]
    .map(([league, results]) => {
      const bestFinish = Math.min(...results.map((row) => row.finish))
      const bestResults = results.filter((row) => row.finish === bestFinish)
      const best = bestResults.at(-1)
      const wins = results.filter((row) => row.finish === 1).length
      const podiums = results.filter((row) => row.finish <= 3).length
      return {
        label: labels[league],
        value: 'P' + best.finish + (league === 'gt' ? ' in class' : ''),
        detail: [bestResults.length > 1 ? bestResults.length + ' times' + (best.track ? ', most recently at ' + best.track : '') : best.track, league === 'gt' ? (best.className || best.classKey) : '',
          wins ? count(wins, league === 'gt' ? 'class win' : 'win') : '',
          podiums ? count(podiums, league === 'gt' ? 'class podium' : 'podium') : ''].filter(Boolean).join(' · '),
      }
    })
}

export function calculateWrapped(source, config, champions = []) {
  const warnings = []
  const starts = source.filter((row) => row.date && eligibleStart(row))
  const unlinked = starts.filter((row) => !row.driver)
  const identified = group(starts.filter((row) => row.driver), (row) => JSON.stringify([raceKey(row), row.driver]))
  const duplicates = [...identified.values()].filter((rows) => rows.length > 1)
  const rows = [...identified.values()].filter((rows) => rows.length === 1).map(([row]) => row)
    .sort((a, b) => a.date.localeCompare(b.date) || raceKey(a).localeCompare(raceKey(b)))
  const annual = within(rows, config.start, config.cutoff)
  const allAnnual = within(starts, config.start, config.cutoff)
  const missingDates = source.filter((row) => !row.date && eligibleStart(row)).length
  if (missingDates) warnings.push(count(missingDates, 'result') + ' lacked a usable race date.')
  if (unlinked.length) warnings.push(count(unlinked.length, 'stored result') + ' lacked a stable driver identity across audited history.')
  if (duplicates.length) warnings.push(count(duplicates.length, 'duplicate driver/race group') + ' excluded from calculations.')
  if (annual.some((row) => !knownLaps([row]))) warnings.push('Missing lap counts suppress affected lap totals and rankings.')
  if (!annual.length) warnings.push('No identifiable race starts in the reporting period.')
  const byDriver = group(annual, (row) => row.driver)
  const previous = group(within(rows, priorDate(config.start), priorDate(config.cutoff)), (row) => row.driver)
  const historical = group(rows, (row) => row.driver)
  const rivals = config.categories.includes('rivals') ? rivalries(annual, config.rivalMinimum) : new Map()
  const eligible = [...byDriver.entries()].filter(([, entries]) => entries.length >= config.minimum)
  const participation = standings(eligible.map(([id, entries]) => ({ id, value: entries.length })))
  const laps = standings(eligible.map(([id, entries]) => ({ id, value: knownLaps(entries) ? sumLaps(entries) : null })))
  const cohortGroups = group(annual.filter((row) => row.league !== 'gt' || row.classKey), cohort)
  const competitive = new Map([...cohortGroups].map(([key, entries]) => [key, standings(
    [...group(entries, (row) => row.driver)].map(([id, results]) => ({
      id, value: results.every((row) => position(row) || disqualified.test(status(row))) ?
        results.filter((row) => position(row) && row.finish === 1).length : null,
    })),
  )]))
  const championGroups = group(champions, (item) => item.driver)
  const coverageIncomplete = Boolean(unlinked.length || duplicates.length || missingDates)
  const participationComplete = !within(unlinked, config.start, config.cutoff).length &&
    !duplicates.some((items) => within(items, config.start, config.cutoff).length) && !missingDates
  const priorYears = new Set(rows.map((row) => row.date.slice(0, 4)).filter((year) => year < config.start.slice(0, 4)))
  const olderRows = rows.filter((row) => priorYears.has(row.date.slice(0, 4)))
  const previousRecord = Math.max(0, ...[...group(olderRows, (row) => JSON.stringify([row.date.slice(0, 4), row.driver])).values()].map((entries) => entries.length))
  const annualLeader = Math.max(0, ...[...byDriver.values()].map((entries) => entries.length))
  const currentRecord = !coverageIncomplete && priorYears.size >= 2 && previousRecord >= 5 &&
    config.start.endsWith('-01-01') && config.start.slice(0, 4) === config.cutoff.slice(0, 4) && annualLeader >= previousRecord
  const currentTies = [...byDriver.values()].filter((entries) => entries.length === annualLeader).length
  const drafts = eligible.map(([id, entries]) => {
    const latest = entries.at(-1)
    const history = historical.get(id)
    const byLeague = group(entries, (row) => row.league)
    const disciplines = [...byLeague.keys()]
    const meaningful = disciplines.filter((league) => {
      const races = byLeague.get(league)
      return races.length >= 2 && races.length * 10 >= entries.length &&
        races.some((race) => race.laps > 0 || race.laps == null)
    })
    const photoLeagues = meaningful.length ? meaningful : [
      disciplines.reduce((lead, league) => byLeague.get(league).length > byLeague.get(lead).length ? league : lead),
    ]
    const tracks = trackCount(entries)
    const total = knownLaps(entries) ? sumLaps(entries) : null
    const starts = slide('Race starts', format(entries.length),
      disciplines.length === 1 ? labels[disciplines[0]] : '', latest.league,
      disciplines.length > 1 ? disciplines.map((key) => ({ label: labels[key], value: entries.filter((row) => row.league === key).length })) : undefined)
    const competing = []
    const milestones = []
    const highlights = []
    const awards = []
    const rankedWins = []
    const eligibleForAwards = config.categories.includes('rankings') && entries.length >= config.personalityMinimum
    const award = (title, value, detail, leagues = photoLeagues) => awards.push({ ...slide(title, value, detail), leagues })
    const trophies = championGroups.get(id) ?? []
    if (config.categories.includes('performance')) {
      if (trophies.length) competing.push({ ...table(trophies.length === 1 ? 'Championship winner' : 'Championships won', '',
        trophies.map((winner) => ({ label: labels[winner.league], value: winner.seasonName, detail: winner.className || winner.classKey }))),
        leagues: [...new Set(trophies.map((winner) => winner.league))] })
      const results = annualResults(entries)
      if (results.length) competing.push({ ...table(results.length > 1 ? 'Best finishes by league' : 'Best finish this year', '', results), leagues: photoLeagues })
      const wins = entries.filter((row) => position(row) && row.finish === 1 && (row.league !== 'gt' || row.classKey))
      const podiums = entries.filter((row) => position(row) && row.finish <= 3 && (row.league !== 'gt' || row.classKey))
      if (eligibleForAwards && wins.length >= 3) award('Victory Collector', count(wins.length, 'win'), 'Race wins and GT class wins during the reporting period.', [...new Set(wins.map((row) => row.league))])
      if (eligibleForAwards && podiums.length >= 5) award('Podium Regular', count(podiums.length, 'podium'), 'Top-three finishes in Cup, IndyCar or your GT class.', [...new Set(podiums.map((row) => row.league))])
      if (wins.length) competing.push({ ...table('Races won', count(wins.length, 'win') + ' in the reporting period.', wins.map((row) => ({
        label: [labels[row.league], row.league === 'gt' ? row.className || row.classKey : ''].filter(Boolean).join(' · '),
        value: row.track || 'Track unavailable', detail: row.date,
      }))), leagues: [...new Set(wins.map((row) => row.league))] })
      const comebacks = [...group(entries, (row) => row.league)].flatMap(([league, races]) => {
        const result = races.filter(position).map((row) => ({ ...row, raceFinish: league === 'gt' ? row.overallFinish : row.finish }))
          .filter((row) => Number.isInteger(row.start) && row.start > 0 && Number.isInteger(row.raceFinish) && row.raceFinish > 0)
          .sort((a, b) => (b.start - b.raceFinish) - (a.start - a.raceFinish))[0]
        return !result || result.start <= result.raceFinish ? [] : [{
          league, label: labels[league], value: '+' + (result.start - result.raceFinish),
          detail: 'P' + result.start + ' to P' + result.raceFinish + (league === 'gt' ? ' overall' : '') + (result.track ? ' · ' + result.track : ''),
        }]
      })
      if (comebacks.length) competing.push({ ...table(comebacks.length > 1 ? 'Biggest comebacks by league' : 'Biggest comeback',
        'Positions gained from start to finish.', comebacks), leagues: comebacks.map((row) => row.league) })
      const recovery = [...comebacks].sort((a, b) => Number(b.value) - Number(a.value))[0]
      if (eligibleForAwards && recovery && Number(recovery.value) >= 15) {
        award('Comeback Kid', recovery.value + ' positions', recovery.label + ' · ' + recovery.detail, [recovery.league])
      }
      const gtFinishes = entries.filter((row) => row.league === 'gt' && row.classKey && position(row))
      const qualifying = [['Class poles', gtFinishes.filter((row) => row.pole === 1).length],
        ['Class fastest laps', gtFinishes.filter((row) => row.fastest === 1).length]]
        .filter(([, value]) => value > 0).map(([label, value]) => ({ label, value: format(value) }))
      if (qualifying.length) competing.push(table('GT pace', '', qualifying, 'gt'))
      const poles = gtFinishes.filter((row) => row.pole === 1).length
      const fastest = gtFinishes.filter((row) => row.fastest === 1).length
      if (eligibleForAwards && poles >= 3) award('Pole King', count(poles, 'GT class pole'), 'Class poles recorded in the GT League.', ['gt'])
      if (eligibleForAwards && fastest >= 3) award('Flying Lap', count(fastest, 'GT class fastest lap'), 'Class fastest laps recorded in the GT League.', ['gt'])
    }
    if (eligibleForAwards && meaningful.length >= 2) award('All-Rounder', count(meaningful.length, 'league'),
      meaningful.map((league) => labels[league] + ' · ' + count(byLeague.get(league).length, 'start')).join(' / '), meaningful)
    if (eligibleForAwards && tracks >= 15) award('Road Warrior', count(tracks, 'track'), 'Distinct recorded tracks visited during the reporting period.')
    for (const [key, scoped] of group(entries.filter((row) => row.league !== 'gt' || row.classKey), cohort)) {
      if (config.categories.includes('rankings') && participationComplete) {
        const rank = competitive.get(key)?.get(id)
        if (rank?.positive) rankedWins.push({ rank, row: scoped[0] })
      }
    }
    const rivalry = rivals.get(id)
    const rival = rivalry?.overall
    if (rival) {
      const league = rival.leagues.length === 1 ? rival.leagues[0] : undefined
      competing.push({ ...slide('Biggest rival this year', rival.other.name, rival.leagues.map((key) => labels[key]).join(' / ') +
        ' · Finished within two positions in ' + rival.close + ' of ' + rival.races +
        (league === 'gt' ? ' shared same-class races.' : ' shared races.') + ' Head-to-head: ' + headToHead(rival) + '.', league), leagues: rival.leagues })
      const hasMore = rivalry.leagues.length > 1 || (rivalry.leagues.length === 1 && rival.leagues.length > 1)
      if (hasMore) competing.push({ ...table('Rivals by league',
        rivalry.leagues.some((entry) => entry.league === 'gt') ? 'GT comparisons count shared races in the same class.' : '',
        rivalry.leagues.map((entry) => ({
          label: labels[entry.league], value: entry.other.name,
          detail: entry.close + ' of ' + entry.races + ' within two positions · ' + headToHead(entry),
        }))), leagues: [...new Set(rivalry.leagues.map((entry) => entry.league))] })
    }
    if (config.categories.includes('rankings') && participationComplete) {
      const attendance = participation.get(id)
      if (eligibleForAwards && attendance?.positive && attendance.top <= 10) {
        award('Ironman', count(entries.length, 'start'), 'Top ' + attendance.top + '% of eligible GRR drivers for starts.')
      }
      const lapRank = laps.get(id)
      if (eligibleForAwards && lapRank?.positive && lapRank.top <= 10) {
        award('Distance Runner', format(total) + ' laps', 'Top ' + lapRank.top + '% for completed laps among drivers with complete lap records.')
      }
      const ranked = [[attendance, 'Race starts'], [lapRank, 'Laps completed']]
        .filter(([rank]) => rank?.positive)
      const [rank, metric] = ranked[0] ?? []
      if (rank) {
        const result = ranking(metric + ' ranking', rank, 'eligible GRR drivers with recorded ' + metric.toLowerCase())
        highlights.push({ ...result, leagues: photoLeagues, ...(metric === 'Race starts' ? {
          title: 'Race starts ranking', value: count(entries.length, 'start'),
          detail: [result.value, result.detail].filter(Boolean).join(' · '),
        } : {}) })
      }
      else if (rankedWins.length) {
        const best = rankedWins.sort((a, b) => (a.rank.top ?? 100) - (b.rank.top ?? 100) || a.rank.rank - b.rank.rank)[0]
        highlights.push(ranking('Wins ranking', best.rank, label(best.row), best.row.league))
      }
    }
    let recordAward
    if (config.categories.includes('history')) {
      if (currentRecord && entries.length === annualLeader) {
        const title = annualLeader === previousRecord ? 'Tied recorded participation mark' :
          currentTies > 1 ? 'Shared new participation mark' : 'Record Breaker'
        recordAward = { ...slide(title, format(annualLeader),
          'Starts in one reporting year compared with the stored results for ' + [...priorYears].sort().join(', ') +
          '. Previous recorded mark: ' + format(previousRecord) + ' starts.'), leagues: photoLeagues }
      }
      const earlier = previous.get(id)
      if (earlier?.length && earlier.length < entries.length && !coverageIncomplete &&
          [...new Set(entries.map((row) => row.league))].every((league) => earlier.some((row) => row.league === league))) {
        milestones.push({ ...slide('More starts than last year', '+' + format(entries.length - earlier.length),
          priorDate(config.start) + ' to ' + priorDate(config.cutoff) + ' compared with this reporting period.', undefined,
          [{ label: priorDate(config.start).slice(0, 4), value: earlier.length }, { label: config.start.slice(0, 4), value: entries.length }]), leagues: photoLeagues })
      }
      const first = history[0]
      if (!coverageIncomplete && first.date >= config.start) milestones.push(slide('First recorded GRR start', first.track || labels[first.league], first.date + ' · ' + labels[first.league], first.league))
      if (!coverageIncomplete) {
        const firstWin = history.find((row) => position(row) && row.finish === 1)
        if (firstWin?.date >= config.start) milestones.push(slide('First recorded GRR win', firstWin.track || labels[firstWin.league], firstWin.date + ' · ' + label(firstWin), firstWin.league))
      }
    }
    const intro = { ...slide('Your GRR Wrapped', '', disciplines.map((league) => labels[league]).join(' · ')), leagues: photoLeagues }
    const lapRows = [...group(entries, (row) => row.league)].map(([league, results]) => ({
      label: labels[league], value: knownLaps(results) ? format(sumLaps(results)) : 'Unavailable',
    }))
    const lapSlide = (total > 0 || (total === null && lapRows.length > 1 && lapRows.some((row) => row.value !== 'Unavailable'))) &&
      { ...slide('Laps completed', total === null ? '' : format(total), total === null ? 'Some leagues have incomplete lap records.' : '',
        undefined, total !== null && disciplines.length > 1 ? leagueBars(entries, sumLaps) : undefined),
        rows: total === null ? lapRows : undefined, leagues: photoLeagues }
    const trackSlide = tracks ? [{ ...slide('Tracks visited', format(tracks),
      disciplines.length > 1 ? 'A track can appear in more than one league.' : '', undefined,
      disciplines.length > 1 ? leagueBars(entries, trackCount) : undefined), leagues: photoLeagues }] : []
    return { id, name: latest.name, leagues: photoLeagues, slides: [intro, { ...starts, leagues: photoLeagues }, ...(lapSlide ? [lapSlide] : []), ...trackSlide,
      ...competing, ...highlights.slice(0, 1)], awards, recordAward, milestones: milestones.slice(0, 1) }
  })
  const awardsByDriver = new Map()
  const awardCounts = new Map()
  // Give drivers with fewer qualifying options first pick, then prefer an
  // earned award that has appeared less often across the community.
  for (const draft of [...drafts].sort((a, b) => a.awards.length - b.awards.length || a.id.localeCompare(b.id))) {
    const selected = draft.recordAward ?? [...draft.awards]
      .sort((a, b) => (awardCounts.get(a.title) ?? 0) - (awardCounts.get(b.title) ?? 0))[0]
    if (!selected) continue
    awardCounts.set(selected.title, (awardCounts.get(selected.title) ?? 0) + 1)
    awardsByDriver.set(draft.id, selected)
  }
  const drivers = drafts.map(({ awards: _awards, recordAward: _record, milestones, ...draft }) => ({
    ...draft, slides: [...draft.slides, ...(awardsByDriver.has(draft.id) ? [awardsByDriver.get(draft.id)] : []), ...milestones],
  }))
  const races = new Set(allAnnual.map(raceKey))
  const recordedTracks = trackCount(annual)
  const gtClasses = [...group(annual.filter((row) => row.league === 'gt' && row.classKey), (row) => row.className || row.classKey)]
    .map(([label, rows]) => ({ label, value: rows.length })).sort((a, b) => b.value - a.value)
  const community = { name: 'GRR Community', leagues: [...new Set(annual.map((row) => row.league))], slides: [
    slide('GRR Community Wrapped', '', ''),
    slide('Races hosted', format(races.size), 'Completed races with recorded starts.', undefined,
      leagueBars(allAnnual, (entries) => new Set(entries.map(raceKey)).size)),
    slide('Driver race starts', format(annual.length), 'Recorded starts tied to a stable racing identity.', undefined, leagueBars(annual, (entries) => entries.length)),
    slide('Drivers with recorded starts', format(byDriver.size), 'A driver can appear in more than one league.', undefined,
      leagueBars(annual, (entries) => new Set(entries.map((row) => row.driver)).size)),
    ...(recordedTracks ? [slide('Tracks visited', format(recordedTracks), 'A track can appear in more than one league.', undefined, leagueBars(annual, trackCount))] : []),
    ...(gtClasses.length ? [slide('GT class participation', '', 'Recorded GT starts by class label across the reporting period.', 'gt', gtClasses)] : []),
    ...(annual.length && participationComplete && knownLaps(annual) ? [slide('Laps completed', format(sumLaps(annual)),
      'Completed laps by league.', undefined,
      leagueBars(annual, sumLaps))] : []),
    ...[...group(champions, (winner) => winner.league)].map(([league, winners]) => table(labels[league] + ' champions', '',
      winners.map((winner) => ({ label: winner.seasonName, value: winner.name, detail: winner.className || winner.classKey })), league)),
  ] }
  return { drivers, community, coverage: { warnings, rows: annual.length, leagues: [...new Set(annual.map((row) => row.league))] } }
}

function ranking(title, rank, context, league) {
  const place = (rank.tied ? 'Tied for ' : 'Rank ') + rank.rank + ' of ' + rank.size
  return slide(title, rank.top ? 'Top ' + rank.top + '%' : place,
    (rank.top ? place + ' · ' : '') + context, league)
}
