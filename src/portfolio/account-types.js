// Investment account types, and how often each kind sends a statement.

const PF_TYPES = {
  "401k": "401(k)",
  "403b": "403(b)",
  "457b": "457(b)",
  ira: "IRA",
  roth_ira: "Roth IRA",
  hsa: "HSA",
  brokerage: "Brokerage",
  "529": "529 plan",
  pension: "Pension",
  other: "Investment account"
};

// How often statements arrive decides when a missing one is worth mentioning.
// Plenty of retirement plans only publish quarterly, and nagging monthly about
// a statement that doesn't exist yet would teach people to ignore the nag.
const PF_CADENCES = { monthly: "Monthly", quarterly: "Quarterly", none: "Don't remind me" };

function pfCadence(account) {
  return account && Object.prototype.hasOwnProperty.call(PF_CADENCES, account.cadence) ? account.cadence : "monthly";
}

export { PF_CADENCES, PF_TYPES, pfCadence };
