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
 ("repair: on payday takes the next period's start", "  if (nextPaydayStr && trueStart >= nextPaydayStr) return savedStart;\n", ""),
 ("repair: the payday itself counts as inside", "trueStart >= nextPaydayStr) return savedStart;", "trueStart > nextPaydayStr) return savedStart;"),
 # Equivalent: currentPeriodStart never returns a date after the one asked
 # about (section 8's sweep), so this guard is only a safety net.
 ("_repair: takes a start still to come (equivalent)", "if (!trueStart || trueStart === savedStart || trueStart > todayStr) return savedStart;", "if (!trueStart || trueStart === savedStart) return savedStart;"),
 ("load doesn't repair", "this.lastPaycheckInputs = repaired !== savedStart ? Object.assign({}, saved.inputs, { periodStartStr: repaired }) : saved.inputs;", "this.lastPaycheckInputs = saved.inputs;"),
 ("recalculate doesn't repair", "const repaired = repairedPeriodStart(schedForStart, todayStr, nextPaydayStr, todayLocal());", "const repaired = todayStr;"),
 ("repair: never moves a start forward", "if (!trueStart || trueStart === savedStart || trueStart > todayStr) return savedStart;", "if (!trueStart || trueStart === savedStart || trueStart > todayStr || trueStart > savedStart) return savedStart;"),
 ("repair: guards payday itself, not the days after", "if (nextPaydayStr && trueStart >= nextPaydayStr) return savedStart;", "if (nextPaydayStr && trueStart >= nextPaydayStr && trueStart === todayStr) return savedStart;"),
 ("recalculate repairs relative to the saved start", "const repaired = repairedPeriodStart(schedForStart, todayStr, nextPaydayStr, todayLocal());", "const repaired = repairedPeriodStart(schedForStart, todayStr, nextPaydayStr, todayStr);"),
 ("load ignores a detected schedule", "const schedule = resolvePaySchedule(this.settings, await readJSON(this.app, FILES.transactions, []));", "const schedule = this.settings.paySchedule;"),
 # Enter Paycheck puts the closing period's start right before comparing.
 ("repair: splits a period at a payday inside it", "  if (savedStart && nextPaydayFrom(schedule, addDays(savedStart, -1)) === savedStart) return savedStart;\n", ""),
 ("Enter Paycheck compares a stale start", "const fixedStart = closingPeriod && sched && !sched.inferred ? repairedPeriodStart(sched, closingStart, closingPeriod.nextPaydayStr, todayLocal()) : closingStart;", "const fixedStart = closingStart;"),
 # A repaired period's history line moves with its start.
 ("a detected schedule moves history lines", "    if (!schedule || schedule.inferred) return;\n    const history = await readJSON(this.app, FILES.paycheckHistory, []);", "    const history = await readJSON(this.app, FILES.paycheckHistory, []);"),
 ("Enter Paycheck normalizes by a detected schedule", "closingPeriod && sched && !sched.inferred ? repairedPeriodStart(", "closingPeriod && sched ? repairedPeriodStart("),
 ("the history line doesn't move with the start", "const moved = redatePaycheckEntry(history, fromDate, toDate, nextPaydayStr);", "const moved = history;"),
 ("re-dating moves any line of that date", "(!p.nextPaydayStr || !nextPaydayStr || p.nextPaydayStr === nextPaydayStr)", "true"),
 ("re-dating keeps the duplicate", "  if (list.some((p) => p && p.date === toDate)) return list.filter((p) => !isOld(p));\n", ""),
]
