// Allocate only the group a turn asks for. Packed strings are immutable; the
// parsed array lives only in the planner's selection stack, never in the
// runtime profile or a per-call cache.
export function transientScenarioBank(packed,parse=JSON.parse){
 const groups={};
 for(const [key,encoded] of Object.entries(packed))Object.defineProperty(groups,key,{enumerable:true,get(){return Object.freeze(parse(encoded));}});
 return Object.freeze(groups);
}
