// Keep enough call-local context for four recent exchanges; selected facts travel separately.
// This history is bounded in memory and is never used to opt in to persistence.
export const CALL_CONTEXT_MESSAGES=8;
