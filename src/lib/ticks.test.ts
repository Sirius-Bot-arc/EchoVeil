import test from 'node:test'
import assert from 'node:assert/strict'
import {fmtTick,logTicks,nearest,niceTicks} from './ticks.ts'
test('nice ticks are round and inside the range',()=>{assert.deepEqual(niceTicks(0,10),[0,2,4,6,8,10]);assert.deepEqual(niceTicks(-1,1,4),[-1,-0.5,0,0.5,1]);assert.deepEqual(niceTicks(5,5),[5])})
test('log ticks',()=>{assert.deepEqual(logTicks(20,2000),[20,50,100,200,500,1000,2000]);assert.deepEqual(logTicks(0,10),[])})
test('nearest and format',()=>{assert.equal(nearest([0,1,2,3],1.6),2);assert.equal(nearest([5],9),0);assert.equal(fmtTick(0.00001),'1e-5');assert.equal(fmtTick(2500),'2500')})
