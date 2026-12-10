// A merchant's name without the city and state banks add to it.

// Guesses a short, reusable merchant name out of a noisy bank description by
// stripping common prefixes (processor codes, POS reference numbers) and
// cutting off everything from the first noise marker onward (dates, card
// numbers, trailing city/state, store numbers). Not perfect for every bank's
// format, but it's editable in the UI — the goal is "much shorter and more
// reusable than the full raw line," not a flawless parse.
const US_STATES = new Set(
  ("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK " +
    "OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR").split(" ")
);

// Removes a trailing state code and up to two preceding city words. Only fires
// when the last token is a real state abbreviation, so names like
// "ACME FOODS, INC." are left alone.
const COMMON_CITIES = new Set(
  ("PORTLAND SEATTLE TACOMA SPOKANE VANCOUVER SALEM EUGENE BEAVERTON GRESHAM HILLSBORO TIGARD TROUTDALE " +
    "BELLEVUE REDMOND KIRKLAND EVERETT RENTON KENT OLYMPIA BOISE DENVER PHOENIX TUCSON AUSTIN DALLAS HOUSTON " +
    "CHICAGO ATLANTA MIAMI ORLANDO TAMPA BOSTON BROOKLYN QUEENS MANHATTAN PHILADELPHIA PITTSBURGH DETROIT " +
    "MINNEAPOLIS DENVERCO SACRAMENTO OAKLAND BERKELEY PASADENA GLENDALE ANAHEIM IRVINE FREMONT SUNNYVALE " +
    "CUPERTINO MOUNTAINVIEW PALOALTO SANJOSE FRANCISCO ANGELES DIEGO VEGAS ANTONIO JOSE YORK ORLEANS " +
    "NASHVILLE MEMPHIS LOUISVILLE COLUMBUS CLEVELAND CINCINNATI INDIANAPOLIS MILWAUKEE OMAHA WICHITA " +
    "ALBUQUERQUE MESA RALEIGH CHARLOTTE RICHMOND NORFOLK BALTIMORE NEWARK JERSEY BUFFALO ROCHESTER SYRACUSE").split(" ")
);

const MULTIWORD_CITY_PREFIXES = new Set(
  ("SAN LAS LOS NEW LAKE FORT FT ST SAINT WEST EAST NORTH SOUTH PORT GRAND SANTA MOUNT PALM BAY VILLAGE").split(" ")
);

function stripTrailingCityState(s) {
  const tokens = s.trim().split(/\s+/);
  if (tokens.length < 2) return s;
  if (!US_STATES.has(tokens[tokens.length - 1])) return s;

  tokens.pop(); // drop the state

  // Only remove the preceding word when it's recognizably a city. Blindly
  // popping a token turns "Amazon Prime WA" into "Amazon" and "SPOTIFY USA NY"
  // into "SPOTIFY", which merges unrelated merchants. Leaving an unknown city
  // in place is harmless — it's at least consistent across charges.
  const last = (tokens[tokens.length - 1] || "").toUpperCase();
  if (tokens.length > 1 && COMMON_CITIES.has(last)) {
    tokens.pop();
    const prev = (tokens[tokens.length - 1] || "").toUpperCase();
    if (tokens.length > 1 && MULTIWORD_CITY_PREFIXES.has(prev)) tokens.pop();
  }
  return tokens.join(" ");
}

function guessMerchantKey(raw) {
  if (!raw) return "";
  let s = raw.trim();

  s = s.replace(/^#\d+\s+POS\s+/i, "");
  s = s.replace(/^POS\s+/i, "");
  s = s.replace(/^Withdrawal Debit Card\s+/i, "");
  s = s.replace(/^SQ\s*\*\s*/i, "");
  s = s.replace(/^TST\*\s*/i, "");

  // Billing noise that varies per charge and would otherwise split one
  // merchant into a new group every month.

  // Phone numbers: 888-802-3080, 855-836-39987, 800.555.1212, (888) 802-3080
  s = s.replace(/\(?\b\d{3}\)?[-.\s]\d{3}[-.\s]\d{4,5}\b/g, " ");

  // Support URLs and billing paths: g.co/helppay, amzn.com/bill, help.max.com/x
  s = s.replace(/\b[\w.-]+\.[a-z]{2,}\/\S*/gi, " ");

  // Reference codes after an asterisk, but ONLY when they look like codes
  // (contain a digit) — "Klarna*TikTok Shop" must keep its suffix, while
  // "Kindle Unltd*HL1CB5" must lose it.
  s = s.replace(/\*\s*(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{3,14}\b/g, " ");

  // Bare trailing reference blobs: 6+ chars of mixed letters AND digits
  s = s.replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,}\b/g, " ");

  s = s.replace(/\s{2,}/g, " ").trim();

  const cutMarkers = [/\bDate\s+\d/i, /\bTYPE:/i, /\s-\s/, /\s#/, /\bCard\s\d/i];
  let cutIndex = s.length;
  for (const marker of cutMarkers) {
    const m = s.match(marker);
    if (m && m.index < cutIndex) cutIndex = m.index;
  }
  s = s.slice(0, cutIndex).trim();

  // Trailing "CITY ST" is location noise, and it splits one merchant into
  // several groups when the same service bills from different cities.
  s = stripTrailingCityState(s);

  // BNPL providers: keep just the provider name for broad matching across plans
  const bnplMatch = s.match(/^(Klarna|Affirm|Afterpay)\b/i);
  if (bnplMatch) s = bnplMatch[1];

  return s.trim() || raw.trim();
}

// Words about how a purchase was made rather than who it was with. Two
// descriptions of one purchase from two sources share a merchant word, not these.
const SIMPLEFIN_STOP_WORDS = new Set([
  "POS", "HOLD", "WITHDRAWAL", "DEBIT", "CREDIT", "CARD", "PURCHASE", "RECURRING", "PAYMENT", "ONLINE", "ACH",
  "TRANSFER", "CHECKCARD", "VISA", "MASTERCARD", "TST", "DATE", "COM", "WWW", "INC", "LLC", "USA", "THE", "AND",
  "PENDING", "AUTHORIZED", "POINT", "SALE", "DEPOSIT", "FROM", "BILL", "PAY", "ELECTRONIC"
]);

function merchantWords(text) {
  return new Set(
    String(text || "")
      .toUpperCase()
      .split(/[^A-Z]+/)
      .filter((w) => w.length >= 3 && !SIMPLEFIN_STOP_WORDS.has(w))
  );
}

export { guessMerchantKey, merchantWords };
