// Keep enough call-local context for about a minute or two of quick exchanges.
// This history is bounded in memory and is never used to opt in to persistence.
export const CALL_CONTEXT_MESSAGES=14;
