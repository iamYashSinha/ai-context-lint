import {readFileSync} from 'node:fs';
import {price} from './score.mjs';
import assert from 'node:assert/strict';

const rows = JSON.parse(readFileSync(process.argv[2] || new URL('trials.json',import.meta.url),'utf8'));
assert.equal(rows.length,20);
const pairs = [];
for (let i=0;i<20;i+=2) {
  const first = i%4===0 ? 'direct' : 'excerpts';
  const two = rows.slice(i,i+2);
  assert.equal(two[0].arm,first);
  const pair = {number:i/2+1,first};
  for (const row of two) {
    assert.equal(row.pair,pair.number);
    assert.equal(row.model,'gpt-6-sol');
    assert.equal(price(row.usage),row.estimatedApiUSD);
    const {input_tokens:input,cached_input_tokens:cached,output_tokens:output}=row.usage;
    pair[row.arm] = {total:input+output,cached,uncached:input-cached,output,
      usd:row.estimatedApiUSD,ms:row.elapsedMs,commands:row.commands.length,exact:Number(row.passed)};
  }
  assert.ok(pair.direct && pair.excerpts);
  pairs.push(pair);
}
function metrics(group,key) {
  const sum = arm => group.reduce((n,p)=>n+p[arm][key],0);
  const direct=sum('direct'), excerpts=sum('excerpts');
  const changes=group.map(p=>1-p.excerpts[key]/p.direct[key]).sort((a,b)=>a-b);
  const middle=Math.floor(group.length/2);
  return {direct,excerpts,reduction:1-excerpts/direct,
    wins:changes.filter(x=>x>0).length, min:changes[0],max:changes.at(-1),
    median:(changes[middle]+changes[group.length-1-middle])/2};
}
for(const first of ['all','direct','excerpts']){
  const group=pairs.filter(p=>first==='all'||p.first===first);
  console.log(first);
  for(const k of ['total','usd','uncached','cached','output','ms','commands','exact']){
    console.log(k,metrics(group,k));
  }
}
