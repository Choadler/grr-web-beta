export const scoreRows = (drivers, config) => {
  if (!config) throw new Error('Save the selected race format points table before publishing.')
  const classes = new Set(drivers.map((row) => row.classKey))
  const output = []
  for (const classKey of classes) {
    const rows = drivers
      .filter((driver) => driver.classKey === classKey)
      .sort((a, b) => Number(a.overallPosition) - Number(b.overallPosition))
    const poleStart = Math.min(...rows.map((row) => Number(row.start) || 9999))
    const fastestDriver = rows
      .filter((row) => Number(row.bestLapTime) > 0)
      .sort(
        (a, b) =>
          Number(a.bestLapTime) - Number(b.bestLapTime) ||
          Number(a.priorPosition ?? a.overallPosition) -
            Number(b.priorPosition ?? b.overallPosition),
      )[0]
    const mostLed = Math.max(0, ...rows.map((row) => Number(row.lapsLed) || 0))
    rows.forEach((driver, index) => {
      const classPosition = index + 1
      const pole = Number(driver.start) === poleStart
      const fastestLap = driver === fastestDriver
      const base =
        Number(config.positions.find((rule) => Number(rule.position) === classPosition)?.points) ||
        0
      const bonus =
        (pole ? Number(config.poleBonus) || 0 : 0) +
        (fastestLap ? Number(config.fastestLapBonus) || 0 : 0) +
        (Number(driver.lapsLed) > 0 ? Number(config.lapLedBonus) || 0 : 0) +
        (mostLed > 0 && Number(driver.lapsLed) === mostLed
          ? Number(config.mostLapsLedBonus) || 0
          : 0)
      const penalty = Math.max(0, Number(driver.penalty) || 0)
      output.push({
        ...driver,
        classPosition,
        pole,
        fastestLap,
        racePoints: base,
        bonus,
        penalty,
        total: base + bonus - penalty,
      })
    })
  }
  for (const classKey of classes) {
    const classRows = output.filter((driver) => driver.classKey === classKey)
    const hasValidLap = classRows.some((driver) => Number(driver.bestLapTime) > 0)
    const fastestCount = classRows.filter((driver) => driver.fastestLap).length
    if (hasValidLap && fastestCount !== 1)
      throw new Error(`Could not assign exactly one fastest lap for ${classKey}.`)
    if (!hasValidLap && fastestCount !== 0)
      throw new Error(`A fastest lap was assigned without valid lap data for ${classKey}.`)
  }
  return output
}
