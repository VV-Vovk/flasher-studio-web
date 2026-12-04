import test from 'node:test';
import assert from 'node:assert/strict';
import {espPreservePlan,espPreparePreserved,espProgramPreserved} from '../public/programmers.js';
import {readFileSync} from 'node:fs';
const session={chip:'esp32c3',flash:4*1048576};
function image(){
 const b=new Uint8Array(0x10030).fill(255),v=new DataView(b.buffer);
 b.fill(0,0,24);b[0]=0xe9;b[1]=1;b[3]=0x20;b[12]=5;
 function row(p,type,subtype,off,size,label){
  b.fill(0,p,p+32);v.setUint16(p,0x50aa,true);b[p+2]=type;b[p+3]=subtype;v.setUint32(p+4,off,true);v.setUint32(p+8,size,true);b.set(new TextEncoder().encode(label),p+12);
 }
 row(0x8000,1,2,0x9000,0x5000,'nvs');
 row(0x8020,0,16,0x10000,0x300000,'app0');
 row(0x8040,1,0x82,0x310000,0xf0000,'spiffs');
 const p=0x10000;b.fill(0,p,p+48);b[p]=0xe9;b[p+1]=1;b[p+3]=0x20;b[p+12]=5;v.setUint32(p+28,4,true);v.setUint32(p+32,0xabcd5432,true);
 return b;
}
test('ESP settings preservation writes only application, never mass erases or writes data partitions',async()=>{
 const b=image(),calls=[],reads=[];
 const s={...session,loader:{readFlash:async(a,n)=>{reads.push([a,n]);return b.slice(a,a+n);},writeFlash:async a=>calls.push(a)}};
 const plan=espPreservePlan(s,b);
 assert.equal(plan.address,0x10000);assert.equal(plan.bytes.length,48);
 await espProgramPreserved(s,b,{},()=>{});
 assert.deepEqual(reads,[[0x8000,4096],[0,0x8000]]);
 assert.equal(calls.length,1);assert.equal(calls[0].eraseAll,false);
 assert.equal(calls[0].fileArray.length,1);assert.equal(calls[0].fileArray[0].address,0x10000);assert.deepEqual(calls[0].fileArray[0].data,b.slice(0x10000));
});
test('Mismatched installed layout or bootloader never falls back to full writing',async()=>{
 for(const badAddr of [0x8000,0]){
  const b=image();let writes=0;
  const s={...session,loader:{readFlash:async(a,n)=>{const copy=b.slice(a,a+n);if(a===badAddr)copy[0]^=1;return copy;},writeFlash:async()=>writes++}};
  await assert.rejects(espProgramPreserved(s,b,{},()=>{}),/отличается/);assert.equal(writes,0);
 }
});
test('Reject multiple application slots, partition overlap, bad app, and unsupported chip',()=>{
 let b=image(),v=new DataView(b.buffer);
 b[0x8042]=0;b[0x8043]=17;assert.throws(()=>espPreservePlan(session,b),/один стандартный/);
 b=image();v=new DataView(b.buffer);v.setUint32(0x8044,0x300000,true);assert.throws(()=>espPreservePlan(session,b),/пересекаются/);
 b=image();b[0x10020]=0;assert.throws(()=>espPreservePlan(session,b),/descriptor/);
 assert.throws(()=>espPreservePlan({...session,chip:'esp32s3'},image()));
});
test('UI validates preserved image before history mutation; offset-aware verification and explicit readback',()=>{
 const h=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const line=h.split("$('flash').onclick=async()=>{if(hwBusy")[1].split('\n')[0];
 assert.ok(line.indexOf('espPreparePreserved')<line.indexOf('d.app=null'));
 assert.match(line,/if\(keepSettings\)appPlan=await driver\.espProgramPreserved/);
 assert.match(line,/if\(readback\)/);assert.match(line,/readFlash\(appPlan\?\.address\|\|0,expected.length\)/);
 assert.match(h,/d\.recordedImage\.address!==undefined/);
 assert.match(h,/keepLocal=!keepSettings&&readback/);
});
