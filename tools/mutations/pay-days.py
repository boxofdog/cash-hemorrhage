# Mutations for twice-a-month paydays on any two days.
# Run: python3 tools/mutate.py tools/mutations/pay-days.py
TESTS = ["test-pay-days.js", "test-export-health.js"]

MUTATIONS = [
 ("days ignored", "return days.length === 2 ? days : [1, 15];", "return [1, 15];"),
 ("no fallback", "return days.length === 2 ? days : [1, 15];", "return days.length === 2 ? days : [];"),
 ("days not sorted", ".sort((a, b) => a - b);\n  return days.length === 2", ";\n  return days.length === 2"),
 ("short months not clamped", "Math.min(d, last)", "d"),
 ("looks one month back too few", "for (let off = -1; off <= 2; off++) {", "for (let off = 0; off <= 2; off++) {"),
 ("looks too few months ahead", "for (let off = -1; off <= 2; off++) {", "for (let off = -1; off <= 0; off++) {"),
 ("next payday not strictly after", ".find((d) => d > fromDateStr) || null", ".find((d) => d >= fromDateStr) || null"),
 ("period start strictly before", ".filter((x) => x <= onDateStr);", ".filter((x) => x < onDateStr);"),
 ("detection forgets the days", "if (daysOfMonth.size === 2) days = [...daysOfMonth].sort((a, b) => a - b);", ""),
 ("detected days not used", "Object.assign({ cadence: detected.cadence, anchor_date: detected.anchor_date, inferred: true }, detected.days ? { days: detected.days } : {})", "{ cadence: detected.cadence, anchor_date: detected.anchor_date, inferred: true }"),
 ("same day accepted", "        if (a === b) {\n          new Notice(\"Enter two different days.\", 6000);\n          return;\n        }\n", ""),
 ("days saved unsorted", "days: [a, b].sort((x, y) => x - y)", "days: [a, b]"),
 ("anchor save drops the days", "Object.assign({}, this.plugin.settings.paySchedule, { cadence: sched.cadence || \"biweekly\", anchor_date: norm })", "{ cadence: sched.cadence || \"biweekly\", anchor_date: norm }"),
 # Monthly paydays on the 29th-31st: the month before the next payday.
 ("monthly start: setMonth overflow is back", "  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);\n  prev.setDate(dueDayInMonth(anchorDay, prev.getFullYear(), prev.getMonth()));", "  const prev = new Date(d);\n  prev.setMonth(prev.getMonth() - 1);"),
 ("monthly start: the next payday's day, not the anchor's", "prev.setDate(dueDayInMonth(anchorDay, prev.getFullYear(), prev.getMonth()));", "prev.setDate(dueDayInMonth(d.getDate(), prev.getFullYear(), prev.getMonth()));"),
 ("monthly start: not held to the month's end", "prev.setDate(dueDayInMonth(anchorDay, prev.getFullYear(), prev.getMonth()));", "prev.setDate(anchorDay);"),
 ("monthly start: two months back", "const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);", "const prev = new Date(d.getFullYear(), d.getMonth() - 2, 1);"),
 ("monthly start: the next payday itself", "  return toLocalISO(prev);\n}", "  return toLocalISO(d);\n}"),
 # Repairing a saved start: in the saved period only, at load and recalculate.
 # Equivalent: currentPeriodStart never returns a date after the one asked
 # about (section 8's sweep), so this guard is only a safety net.
 ("_repair: takes a start still to come (equivalent)", "if (!trueStart || trueStart === savedStart || trueStart > todayStr) return savedStart;", "if (!trueStart || trueStart === savedStart) return savedStart;"),
 ("load doesn't repair", "this.lastPaycheckInputs = repaired !== savedStart ? Object.assign({}, saved.inputs, { periodStartStr: repaired }) : saved.inputs;", "this.lastPaycheckInputs = saved.inputs;"),
 ("recalculate doesn't repair", "const repaired = repairedPeriodStart(schedForStart, todayStr, nextPaydayStr, todayLocal(), await this.periodsOnRecord());", "const repaired = todayStr;"),
 ("repair: never moves a start forward", "if (!trueStart || trueStart === savedStart || trueStart > todayStr) return savedStart;", "if (!trueStart || trueStart === savedStart || trueStart > todayStr || trueStart > savedStart) return savedStart;"),
 ("recalculate repairs relative to the saved start", "const repaired = repairedPeriodStart(schedForStart, todayStr, nextPaydayStr, todayLocal(), await this.periodsOnRecord());", "const repaired = repairedPeriodStart(schedForStart, todayStr, nextPaydayStr, todayStr, await this.periodsOnRecord());"),
 ("load ignores a detected schedule", "const schedule = resolvePaySchedule(this.settings, await readJSON(this.app, FILES.transactions, []));", "const schedule = this.settings.paySchedule;"),
 # Enter Paycheck puts the closing period's start right before comparing.
 ("repair: not only the schedule's current period", "  if (nextPaydayStr && nextPaydayFrom(schedule, todayStr) !== nextPaydayStr) return savedStart;\n", ""),
 ("repair: moves back into another period", "  if (savedStart && trueStart < savedStart && (otherPeriods || []).some(inTheWay)) return savedStart;\n", ""),
 ("repair: other periods by their starts only", "const inTheWay = ([from, to]) => from < savedStart && (to ? to > trueStart : from >= trueStart);", "const inTheWay = ([from]) => from < savedStart && from >= trueStart;"),
 ("repair: records not consulted", "    return history.filter((h) => h && h.date).map((h) => [h.date, h.nextPaydayStr || null])", "    return [].filter((h) => h && h.date).map((h) => [h.date, h.nextPaydayStr || null])"),
 ("repair: splits a period at a payday inside it", "  if (savedStart && nextPaydayFrom(schedule, addDays(savedStart, -1)) === savedStart) return savedStart;\n", ""),
 ("a roll after a change of schedule overlaps the lapsed period", "const rolledStart = scheduledStart && nextPaydayStr && scheduledStart < nextPaydayStr ? nextPaydayStr : scheduledStart;", "const rolledStart = scheduledStart;"),
 ("Enter Paycheck compares a stale start", "const fixedStart = closingPeriod ? repairedPeriodStart(sched, closingStart, closingPeriod.nextPaydayStr, todayLocal(), await this.periodsOnRecord()) : closingStart;", "const fixedStart = closingStart;"),
]
