import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCupRaceIntervals, discoverCupSeasons, normalizeCupSeason, parseCupRaceIntervals, parseCupSchedule, validateCupSeason } from '../../functions/_shared/cupSrh.js'
import { formatCupInterval } from '../../functions/api/cup.js'

test('discovers Cup seasons without guessing IDs', () => {
  const rows = discoverCupSeasons('<a href="season_schedule.php?season_id=26393">Season 1</a><a href="season_schedule.php?season_id=26393">Season 1</a> seasons=[{id:27909,sname:"Winter Season"}]')
  assert.deepEqual(rows.map((row: { srhSeasonId: number }) => row.srhSeasonId), [26393, 27909])
})

test('extracts SRH race intervals by participant ID and attaches them to normalized rows', () => {
  const intervals = parseCupRaceIntervals('drivers=[{id:7,rpid:101,fp:1,intv:0,laps:200},{id:8,rpid:102,fp:2,intv:0.8328,laps:200},{id:9,rpid:103,fp:3,intv:9999.0001,laps:199}]')
  const event = { results: [
    { srhRaceParticipantId: 101 },
    { srhRaceParticipantId: 102 },
    { srhRaceParticipantId: 103 },
  ] }

  assert.deepEqual(applyCupRaceIntervals(event, intervals).results.map((row: { finishInterval: number | null }) => row.finishInterval), [0, 0.8328, 9999.0001])
})

test('formats SRH seconds for same-lap cars and lap counts for lapped cars', () => {
  const leader = { finish_position: 1, laps_completed: 200, finish_interval: 0 }
  assert.equal(formatCupInterval(leader, leader), '—')
  assert.equal(formatCupInterval({ finish_position: 2, laps_completed: 200, finish_interval: 0.8328 }, leader), '+0.833')
  assert.equal(formatCupInterval({ finish_position: 12, laps_completed: 199, finish_interval: 9999.0001 }, leader), '1 Lap')
  assert.equal(formatCupInterval({ finish_position: 16, laps_completed: 197, finish_interval: 29997.0001 }, leader), '3 Laps')
})

test('normalizes race and stage sessions with stable SRH IDs', () => {
  const normalized = normalizeCupSeason({ lss:{series_id:'12921',season_id:'1',season_name:'Test'}, rps:{'7':{drid:'7',name:'Driver, Test',pos2:'1',tpts:'40',starts:'1',wins:'1'}}, tracks:{'9':{track_name:'Track',config_name:'Oval'}}, schedules:[{schedule_id:'11',race_date:1,config_id:'9',points_count:'Y',race_id:{'-0.9':'20','0.0':'21'},drivers:{'20':{'7':{race_participant_id:'100',race_id:'20',driver_id:'7',finish_pos:'1',stage_points:'10'}},'21':{'7':{race_participant_id:'101',race_id:'21',driver_id:'7',finish_pos:'1',qualify_pos:'1',total_points:'40'}}}}] })
  assert.equal(normalized.drivers[0].displayName, 'Test Driver')
  assert.equal(normalized.events[0].sessions[0].sessionType, 'SEGMENT')
  assert.equal(normalized.events[0].results.length, 2)
  assert.deepEqual(validateCupSeason(normalized), [])
})

test('excludes an SRH Chase control marker and keeps race rounds contiguous', () => {
  const normalized = normalizeCupSeason({
    lss: { series_id: '12921', season_id: '1', season_name: 'Test' },
    tracks: { '14': { track_name: 'Darlington Raceway' }, '15': { track_name: 'Gateway' } },
    schedules: [
      { schedule_id: '28', race_date: 1, config_id: '14', event_name: 'GRR Southern 500' },
      { schedule_id: '29', race_date: 1, config_id: '', chase: 'Y', event_name: 'GRR Chase For the Cup', race_id: { '0.0': '376853' } },
      { schedule_id: '30', race_date: 2, config_id: '15', event_name: 'GRR Cup Series @ Gateway' },
      { schedule_id: '31', race_date: 3, config_id: null, event_name: 'Upcoming race' },
    ],
  })

  assert.deepEqual(normalized.events.map((event) => [event.round, event.eventName]), [
    [1, 'GRR Southern 500'],
    [2, 'GRR Cup Series @ Gateway'],
    [3, 'Upcoming race'],
  ])
  assert.equal(normalized.events[2].track, 'To Be Determined')
})

test('reads a schedule before SRH has standings and preserves races without tracks', () => {
  const html = `
    <button>Winter Season 26-27</button><ul class='dropdown-menu'><ul>
    <li><a href='season_schedule.php?season_id=31237'>Schedule</a></li>
    <li><a href='javascript:gSetActiveSeason(5601,12921, 31237)'>Set Active Season</a></li>
    </ul></ul>
    <table id='sched_table'>
      <tr id='sch_382428'><td>1</td><td>Nov 30, 2026</td><td>Yes</td><td>&nbsp;</td>
        <td><div><b>GRR Cup Series - Week 1</b></div></td><td>&nbsp;</td></tr>
      <tr id='sch_382429'><td>&nbsp;</td><td>Dec 7, 2026</td><td>&nbsp;</td><td>&nbsp;</td>
        <td><div><b>GRR Chase For the Cup</b></div></td><td>&nbsp;</td></tr>
      <tr id='sch_382430'><td>2</td><td>Dec 14, 2026</td><td>No</td><td>&nbsp;</td>
        <td><div><a href='config_stats.php?config_id=157'>Daytona International Speedway Oval</a></div></td><td>100 Laps</td></tr>
    </table>`
  const { season, drivers, events } = parseCupSchedule(html, 31237)
  assert.equal(season.name, 'Winter Season 26-27')
  assert.deepEqual(drivers, [])
  assert.deepEqual(events.map((event) => [event.srhScheduleId, event.round, event.raceDate, event.track, event.scheduledLaps, event.pointsCount]), [
    [382428, 1, '2026-11-30', 'To Be Determined', null, 1],
    [382430, 2, '2026-12-14', 'Daytona International Speedway Oval', 100, 0],
  ])
  assert.throws(() => parseCupSchedule(html, 28581), /Unexpected SimRacerHub Cup schedule/)
})
