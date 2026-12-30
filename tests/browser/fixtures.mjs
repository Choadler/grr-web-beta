// Browser-only fixtures. All hostnames and all API traffic are intercepted by the review runner.
export const recapSlug = '40000000-0000-4000-8000-000000000001'
export const recapRoute = '/wrapped/2026/driver/' + recapSlug
export const driver = 'Alexandra Montgomery-Richardson'
const season = { id: 'review', name: 'Review season', status: 'active', raceTime: '20:30', timezone: 'America/New_York' }
const previous = { ...season, id: 'archive', name: 'Archived review season', status: 'archived' }
export const classes = [
  { key: 'gtp', label: 'GTP' }, { key: 'gold', label: 'GT3 Gold' }, { key: 'silver', label: 'GT3 Silver' },
  { key: 'bronze', label: 'GT3 Bronze' }, { key: 'long-class', label: 'Invitational Endurance Touring Championship' },
]
const rows = [driver, 'Morgan Reed', 'Sam Taylor'].map((name, i) => ({
  rank: i + 1, position: i + 1, driver: name, team: 'Review Racing', points: 126 - i * 12, laps: 43, starts: 3, wins: 1, status: 'Running',
}))
const race = { eventId: 'race1', sourceEventId: 'race1', round: 1, eventName: 'Review Endurance Race', track: 'Road America', time: '20:30',
  date: '2026-11-18', status: 'completed', state: 'done', eventStatus: 'scheduled', winner: driver, winnerId: 1, pole: 'Sam Taylor', format: 'endurance' }
const config = { start: '2026-01-01', cutoff: '2026-11-30', release: '2026-12-01', campaignEnd: '', theme: 'grid', categories: [] }
const recap = { year: 2026, name: driver, config, leagues: ['cup','gt'], slides: [
  { title: 'Your GRR Wrapped', value: '', detail: '' },
  { title: 'Race finishes', value: '12,345', detail: 'Season results', rows: rows.map(row => ({ label: row.driver, value: String(row.points), detail: 'Season points' })) },
] }
const linkedRecords = ['cup','gt','indycar'].map(league => ({ league, driver_key:'41', name:driver }))
const history = { seasons:[season], races:[{...race,id:race.eventId,seasonId:season.id}],
  results:[{eventId:race.eventId,driver,customerId:41,driverId:41,finish:1,start:2,points:126,classKey:'gtp',classPosition:1,overallPosition:1}] }
const adminState = { seasons:[{...season,isComplete:false,dropWeeks:0,dropStartRound:2}, previous], classes:{},
  points:{}, schedule:[], assignments:[], teams:[], results:{}, imports:[] }
const dashboard = { name: driver, avatar: null, admin: true, memberships: ['gt','cup'], links: [], claims: [], matching: 'no_match', verifiedAt: 0 }
const photos = ['cup','gt','indycar'].map((league, i) => ({ id: 'review-' + i, league, photographer: 'Review photographer',
  imageUrl: '/assets/home/' + ['cup-series','gt-league','indycar'][i] + '.webp', status: 'approved', showcaseEnabled: true }))

function longCareer(count) {
  const races = Array.from({length:count}, (_, i) => ({...history.races[0], id:'race-' + i, round:i+1}))
  return {...history, races, results:races.map(event => ({...history.results[0],eventId:event.id}))}
}

function rallyFixture(url, selected, empty, gridSize) {
  const q = url.searchParams
  const seasons = [season, previous].map(s => ({...s, isComplete:s.status === 'archived'}))
  const sportingCode = empty ? '' : 'Rally review fixture\n\nSection for testing paragraph layout.'
  if (q.has('list')) return {seasons}
  if (q.get('view') === 'rules') return {sportingCode}
  const roster = Array.from({length:empty ? 0 : gridSize}, (_, i) => ({
    id:String(41+i), seasonId:selected.id, driverName:rows[i]?.driver ?? 'Review Driver ' + i,
    driverKey:String(41+i), customerId:41+i, active:true,
  }))
  const sessions = ['heat','feature'].map((role,i) => ({
    key:role, role, name:i ? 'Feature' : 'Heat 1', order:i+1, maxGridSize:Math.max(16,gridSize),
    scoringMode:i ? 'championship' : 'progression', primaryEvent:Boolean(i), laps:10,
  }))
  const format = {raceType:'heat', sessions, advancementRules:[{
    id:'rule1', sourceSessionKeys:['heat'], destinationSessionKey:'feature', criteria:'finish-position', gridMethod:'source-finish',
  }]}
  const scoring = {eventStrategy:'cumulative', tables:{}, bonuses:[]}
  const eventPoints = roster.map(({driverKey,driverName},i) => ({
    driverKey, driverName, driver:driverName, totalPoints:10-i, sessions:{
      heat:{progressionPoints:10-i, championshipPoints:0, bonusPoints:0, manualAdjustment:0},
      feature:{progressionPoints:0, championshipPoints:10-i, bonusPoints:0, manualAdjustment:0},
    },
  }))
  const schedule = empty ? [] : ['official','provisional','scheduled'].map((status,i) => ({
    id:'rally'+i, eventId:'rally'+i, seasonId:selected.id, round:i+1, status,
    name:'Review Rally Round ' + (i+1), track:race.track, trackConfig:'Review circuit',
    date:['2026-10-25','2026-11-01','2027-03-14'][i], time:season.raceTime, timezone:season.timezone,
    raceType:format.raceType, format, winner:i === 2 ? '—' : driver, winners:i === 2 ? [] : [{session:'Feature',driver}],
    resultsUrl:'/grrx-rally/results?event=rally'+i+'&season='+selected.id,
  }))
  const state = {season:seasons.find(s => s.id === selected.id), seasons, sportingCode}
  if (url.pathname.startsWith('/admin/')) {
    const event = schedule.find(e => e.id === q.get('event'))
    const entries = sessions.flatMap(({key}) => roster.map((r,i) => ({...r,sessionKey:key,startingPosition:i+1,assignmentSource:'manual'})))
    const finished = event && event.status !== 'scheduled'
    return {...state, events:schedule, roster,
      formatTemplates:[{id:'review-format',name:'Review heats',config:format,archived:false,raceType:format.raceType}],
      scoringTemplates:[{id:'review-points',name:'Review points',config:scoring,archived:false}],
      selectedEvent:event ? {...event, scoring, entries, eventPoints:finished ? eventPoints : [],
        sessions:sessions.map(s => ({...s,status:finished ? 'complete' : 'scheduled'})),
        results:finished ? entries.map(r => ({...r, startPosition:r.startingPosition, finishPosition:r.startingPosition,
          lapsCompleted:10, fastestLap:r.startingPosition===1, status:'finished'})) : [],
      } : null,
    }
  }
  const events = schedule.slice(0,2).map(event => ({...event,sourceEventId:event.id,scoringStrategy:scoring.eventStrategy,eventPoints,
    sessions:sessions.map(s => ({...s,id:s.key,label:s.name,status:'complete',
      rows:eventPoints.map((r,i) => ({driver:r.driver,driverKey:r.driverKey,position:i+1,start:i+1,laps:10,
        fastestLap:i === 0,status:'finished',...r.sessions[s.key],adjustment:0,total:r.sessions[s.key].championshipPoints,
        advancementStatus:s.primaryEvent ? null : 'advancing',advancesTo:s.primaryEvent ? [] : ['Feature']})),
    })),
  }))
  const standings = eventPoints.map((r,i) => ({...r,rank:i+1,points:2*r.totalPoints,eventsEntered:2,featureStarts:2,
    featureWins:i ? 0 : 2, heatWins:i ? 0 : 2, podiums:i<3 ? 2 : 0, poles:0, fastestLaps:i ? 0 : 4}))
  return {...state, schedule, standings, events}
}

export function fixture(url, { raceCount = 1, gridSize = 3, leagueStatus, classCount = 3, sponsor = false, guest = false, empty = false, fail = '', partial = false } = {}) {
  const path = url.pathname, q = url.searchParams
  if (path === fail) return undefined
  const activeClasses = q.get('season') === 'archive' ? [{ key: 'gt3-am', label: 'Historic GT3 AM' }] : classes.slice(0, classCount)
  const selected = q.get('season') === 'archive' ? previous : season
  if (path === '/api/grrx-rally' || path === '/admin/api/grrx-rally') return rallyFixture(url, selected, empty, gridSize)
  if (path.endsWith('/league-status')) return leagueStatus ?? { cup: true, gt: true, indycar: false }
  if (path.endsWith('/sponsor-popup')) return { enabled: sponsor }
  if (path === '/api/partners' || path === '/admin/api/partners') return { revision: 1, partners: [] }
  if (path === '/api/grr-stats') return { uniqueDrivers: 35, races: 14, totalLaps: 1250 }
  if (path === '/api/gallery' || path === '/admin/api/gallery') return { photos: photos.filter(p => !q.get('league') || q.get('league') === p.league) }
  if (path === '/api/driver-profile') return { name: driver, claimed: false, avatar: null, records: linkedRecords }
  if (path === '/api/driver-comparison') {
    const data = raceCount === 1 ? history : longCareer(raceCount)
    return { cup: data, gt: data, indycar: data }
  }
  if (path === '/admin/api/gt/stewarding') return q.has('archive') ? { rows: [], more: false } : { races: [], settings: { version: 0, roster: [], announcements: {}, sponsor: '' } }
  if (path === '/api/gt-stewarding' && q.has('id')) return null
  if (path === '/api/gt-stewarding') return q.has('catalog') ? { seasons: [], races: [], classes: [] } : { rows: [], more: false }
  if (path === '/api/account/stewarding' && !guest) return { rows: [], activity: [], more: false }
  if (path === '/api/account' || path.startsWith('/api/account/')) return guest ? { error: 'sign_in_required' } : dashboard
  if (path === '/api/wrapped/catalog') return [{ year: 2026, state: 'live', config, banner: true }]
  if (path.startsWith('/api/wrapped/driver/') || path.startsWith('/api/wrapped/community/')) return recap
  if (path.startsWith('/api/wrapped/me')) return { status: guest ? 'guest' : 'claim', editions: [] }
  if (path === '/admin/api/wrapped' && q.has('year')) return { year:2026, state:'draft', config:JSON.stringify({...config,minimum:1,rivalMinimum:5,personalityMinimum:5}), generated:0, pending:0, eligible:0 }
  if (path === '/api/wrapped/profile' || path === '/admin/api/wrapped') return []
  if (path === '/api/sporting-code') return null // 404 selects the repository's official fallback document.
  if (path === '/admin/api/sporting-code') return { draft:null, published:null, revisions:[] }
  if (path === '/admin/api/gt/announcements') return { rows:[], next:null }
  if (path.startsWith('/api/wrapped/event/')) return { ok: true }
  if (['/api/gt','/api/cup','/api/indycar'].includes(path)) {
    const gt = path.endsWith('/gt')
    if (q.get('list') === 'classes') return { classes: activeClasses }
    if (q.has('list')) return { seasons: [season, previous] }
    if (q.get('view') === 'history') return { stats: [], records: [] }
    if (q.get('view') === 'playoffs') return { season: selected, playoffs: null }
    const honors = Object.fromEntries(activeClasses.map(c => [c.key, { winner: { name: driver }, pole: { name: 'Sam Taylor' } }]))
    const grid = gridSize <= rows.length ? rows.slice(0,gridSize) : [
      ...rows, ...Array.from({length:gridSize-rows.length}, (_, i) => ({
        ...rows[0], rank:i+4, position:i+4, driver:'Endurance Driver ' + (i+4), team:'Grassroots Invitational Endurance Racing Team',
      })),
    ]
    const byClass = Object.fromEntries(activeClasses.map(c => [c.key, grid]))
    if (partial && gt) { byClass.gold = []; delete byClass.silver }
    return { season: selected, classes: activeClasses, standings: gt ? byClass : rows, teamStandings: Object.fromEntries(activeClasses.map(c => [c.key, [{rank:1,driver:'Review Racing',drivers:driver,points:126}]])),
      schedule: [{ ...race, honors }], events: empty ? [] : [{ id: 1, sourceEventId: race.eventId, label: race.eventName, track: race.track,
        date: race.date, sessions: ['Overall', ...(gt ? activeClasses.map(c => c.label) : ['Stage 1', 'Stage 2'])].map((label,i) => ({ id:i, label, rows })) }] }
  }
  if (path === '/admin/api/cup') return { seasons: [] }
  if (path === '/admin/api/gt' || path === '/admin/api/indycar') return adminState
  if (path.startsWith('/admin/api/accounts')) return { id: 'review', permission: 'super_admin', rows: [], total: 0, limit: 25, accounts: [], claims: [], links: [], history: [], logs: [], accountTotal: 0, nextLog:null, moreClaims:false, config:{ mappings:{}, automatic:false } }
  if (path.includes('sponsorship')) return { requests: [], sponsorships: [] }
  if (path.includes('penalt')) return { penalties: [], sanctions: [], drivers: [], ledger: [], seasons: [] }
  return undefined
}
