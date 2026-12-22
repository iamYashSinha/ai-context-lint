import {execFileSync} from 'node:child_process';
import {mkdtempSync,cpSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {price, grade} from './score.mjs';

const base = fileURLToPath(new URL('.',import.meta.url));
const arm = process.argv[2];
if (!['direct','excerpts'].includes(arm)) throw Error('Choose direct or excerpts');
const model = 'gpt-6-sol';
const root = mkdtempSync(join(tmpdir(),'cart-'));
const cwd = join(root,'shop');
cpSync(join(base,'shop'),cwd,{recursive:true});
const task = 'Change the discount in my cart';
let prompt = task + ' from 10% to 15%. Preserve eligibility, rounding and receipt formatting. Propose a single line replacement. Return only JSON with string fields file (relative filename), before (exact original line), after (replacement line). Do not edit files. You may read files in the shop if needed.';
try {
  const start = performance.now();
  let bundleTokens;
  if (arm === 'excerpts') {
    const out = join(root,'context.md');
    const report = JSON.parse(execFileSync(process.execPath,[join(base,'../../dist/cli.js'),cwd,'--task',task,'--excerpts','--json','--output',out]));
    bundleTokens = report.excerptBundle.estimatedTokens;
    prompt += '\n\n'+readFileSync(out,'utf8');
    rmSync(out);
  }
  const prepared = performance.now();
  const raw = execFileSync('codex',['exec','--json','--ephemeral','--skip-git-repo-check','--ignore-user-config','--sandbox','read-only','-m',model,'-c','model_reasoning_effort="low"','-'],{cwd,input:prompt,encoding:'utf8',timeout:150000,maxBuffer:4000000});
  const elapsedMs = Math.round(performance.now()-start);
  const events = raw.trim().split('\n').map(x=>JSON.parse(x));
  const turns = events.filter(e=>e.type==='turn.completed');
  if (turns.length!==1 || events.some(e=>e.type==='turn.failed')) throw Error('Missing or ambiguous turn usage');
  const usage = turns[0].usage;
  const items = events.filter(e=>e.type==='item.completed').map(e=>e.item);
  const answer = items.filter(i=>i.type==='agent_message').at(-1)?.text ?? '';
  console.log(JSON.stringify({arm,model,usage,estimatedApiUSD:price(usage),elapsedMs,prepMs:Math.round(prepared-start),bundleTokens,commands:items.filter(i=>i.type==='command_execution').map(i=>i.command),answer,passed:grade(answer)},null,2));
} finally {
  rmSync(root,{recursive:true,force:true});
}
