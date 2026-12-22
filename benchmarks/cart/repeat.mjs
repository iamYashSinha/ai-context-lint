import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const output = process.argv[2];
if (!output) throw Error('Supply a JSON results path');
const rows = existsSync(output) ? JSON.parse(readFileSync(output,'utf8')) : [];
const order = ['direct','excerpts','excerpts','direct'];
for (let i=0;i<20;i++) {
  const arm=order[i%4];
  const pair=Math.floor(i/2)+1;
  if (rows[i]) {
    if (rows[i].pair!==pair || rows[i].arm!==arm) throw Error('Invalid trial order');
    continue;
  }
  const result=JSON.parse(execFileSync(process.execPath,[
    fileURLToPath(new URL('run.mjs',import.meta.url)),arm
  ],{encoding:'utf8',stdio:['ignore','pipe','inherit']}));
  rows.push({pair,...result});
  writeFileSync(output,JSON.stringify(rows,null,2)+'\n');
  console.log(pair,arm,result.usage.input_tokens,result.estimatedApiUSD,result.passed);
}
