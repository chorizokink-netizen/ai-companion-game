import test from 'node:test';import assert from 'node:assert/strict';import {allowNativeReaction} from './native-reaction-policy.mjs';
test('exact speaking pair does not force a redundant silent expression',()=>{
 assert.equal(allowNativeReaction({reaction:'smile',recordedPresented:true}),false);
 assert.equal(allowNativeReaction({reaction:'farewell',recordedPresented:true}),true);
});
test('meaningful changed emotion and later recurrence still animate; redundant immediate same expression stays listening',()=>{
 const previous={key:'smile',at:1000};
 assert.equal(allowNativeReaction({reaction:'smile',previous,now:12000}),false);
 assert.equal(allowNativeReaction({reaction:'empathy',previous,now:12000}),true);
 assert.equal(allowNativeReaction({reaction:'smile',previous,now:26000}),true);
 assert.equal(allowNativeReaction({reaction:'smile',now:1}),true);
});
