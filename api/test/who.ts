// Who tries, and the words of the contract (`x-who` in `company-specs`) that are true for them. refunds belongs to Checkout, and Chloe of Settlement is on call.
export const WHO: Record<string, string[]> = {
  'leila-haddad': ['person', 'team'], 'sofia-marques': ['person', 'team'], 'ben-whitfield': ['person'],             // an engineer, an approver, and Product
  'ravi-shah': ['person'], 'chloe-dubois': ['person', 'on-call'], 'daniel-okafor': ['person', 'security'], 'tom-fischer': ['person', 'platform'],
  'an-auditor': ['guest'], 'nobody-we-know': [],
  'pave-approval': ['pave-approval'], 'letterbox-production': ['letterbox'], 'look-door-production': ['look-door'],
}
