// SimpleFIN Bridge limits. Requests are capped at 43 days on purpose; see
// docs/HANDOFF.md.

//
// Optional bank sync through SimpleFIN Bridge. Accounts that aren't linked keep
// using Import CSV; nothing here runs unless the user connects and presses Sync.
//
// The protocol, briefly: a setup token is a base64-encoded claim URL. POSTing to
// it once returns an access URL with Basic-auth credentials in it; the token is
// spent. GET {access}/accounts then returns accounts, balances and transactions.
// The Bridge expects about 24 requests a day and disables access for going well
// past that. It now recommends asking for no more than 45 days at a time, and
// warns (and says it may later refuse) when asked for more.

// Obsidian's secret-storage id rules: lowercase alphanumeric and dashes.
const SIMPLEFIN_SECRET_ID = "budget-tracker-simplefin-access";

// 43 rather than 45: the Bridge measures the span itself, from the start date
// the request gives (the earlier of local and UTC midnight, which west of UTC
// is up to a day before local midnight) to the moment it arrives. 43 stays
// inside 45 at any hour in any timezone.
const SIMPLEFIN_MAX_DAYS = 43;

// The Bridge's own advice: overlap each fetch by about five days so nothing
// posting late falls between two syncs. De-duplication absorbs the overlap.
const SIMPLEFIN_OVERLAP_DAYS = 5;

// Stops short of the Bridge's ~24/day, where tokens start getting disabled.
const SIMPLEFIN_DAILY_LIMIT = 20;

// How long after a purchase it can post. Only used when SimpleFIN gives the
// posting date alone, to recognise the same purchase in a CSV dated the day it
// was made.
const SIMPLEFIN_POSTING_LAG_DAYS = 7;

// A request that hasn't answered by then is given up on, so a hung connection
// can't leave Sync stuck.
const SIMPLEFIN_TIMEOUT_MS = 60000;

// The Bridge's advice about the request itself ("Requested date range exceeds
// recommended range…"), not a problem with any account's data. It mustn't
// hold accounts back from counting as imported: it names no account, so it
// read as covering all of them, no account's import date ever moved, and every
// sync asked for the full window again — which is what set the warning off.
const SIMPLEFIN_ADVISORY = /recommended range|may be capped/i;

// A bank connection SimpleFIN can't sign in to any more.
const SIMPLEFIN_AUTH = /auth(entication)? required|may need attention|re-?authenticat|credentials|sign(ed)? ?in|log(ged)? ?in|password|\bmfa\b|verification code/i;

export {
  SIMPLEFIN_ADVISORY, SIMPLEFIN_AUTH, SIMPLEFIN_DAILY_LIMIT, SIMPLEFIN_MAX_DAYS,
  SIMPLEFIN_OVERLAP_DAYS, SIMPLEFIN_POSTING_LAG_DAYS, SIMPLEFIN_SECRET_ID, SIMPLEFIN_TIMEOUT_MS
};
