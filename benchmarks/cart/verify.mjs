import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {price,grade} from './score.mjs';

const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const sample = JSON.parse(read('pilot.json'));
assert.deepEqual(sample.map(x=>x.arm),['direct','excerpts']);
assert.equal(price({input_tokens:1000,cached_input_tokens:900,output_tokens:10}),0.00048);
assert.throws(()=>price({input_tokens:1,cached_input_tokens:2,output_tokens:0}));
assert.equal(grade('{}'),false);

const moduleURL = source => 'data:text/javascript;base64,'+
  Buffer.from(stripTypeScriptTypes(source)).toString('base64');
const membership = moduleURL(read('shop/membership.ts'));
const original = read('shop/pricing.ts').replace('./membership.js',membership);
const reference = await import(moduleURL(original));
const trials = JSON.parse(read('trials.json'));
assert.equal(trials.length,20);
for(const [i,row] of trials.entries()){
  assert.equal(row.pair,Math.floor(i/2)+1);
  assert.equal(row.arm,['direct','excerpts','excerpts','direct'][i%4]);
  if(row.arm==='excerpts') assert.equal(row.bundleTokens,337);
}
for(const row of [...sample,...trials]){
  assert.equal(row.model,'gpt-6-sol');
  assert.equal(price(row.usage),row.estimatedApiUSD);
  assert.equal(row.passed,grade(row.answer));
  assert.ok(row.passed);
  const {before,after}=JSON.parse(row.answer.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g,''));
  assert.equal(original.split(before).length,2);
  const pricing=moduleURL(original.replace(before,after));
  const {cartTotal}=await import(moduleURL(read('shop/cartDiscount.ts').replace('./pricing.js',pricing)));
  for(const [amount,member,total] of [[4999,true,4999],[5000,true,4250],[5000,false,5000],[5010,true,4258],[10000,true,8500]]){
    assert.equal(cartTotal(amount,member),total);
  }
  const receiptArgs=[[{name:'Bag',priceCents:5000,quantity:1}],750,'USD','en-US'];
  assert.equal((await import(pricing)).printReceipt(...receiptArgs),reference.printReceipt(...receiptArgs));
  console.log(row.arm,'passed 5 cart cases and receipt check');
}
