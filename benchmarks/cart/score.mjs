// GPT-6 Sol standard short-context USD per million, 2026-12-22.
// https://developers.openai.com/api/docs/models/gpt-6-sol
export function price({input_tokens:i,cached_input_tokens:c,output_tokens:o,cache_write_input_tokens:w=0}) {
  if (![i,c,o,w].every(n=>Number.isSafeInteger(n)&&n>=0)||c>i) throw Error('Invalid usage');
  if (w) throw Error('Check cache-write accounting before estimating');
  return ((i-c)*20+c*2+o*100)/1e7;
}

// Accept only the known safe edit. Never execute arbitrary model output.
export function grade(answer) {
  try {
    const {file,before,after} = JSON.parse(answer.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g,''));
    return file==='pricing.ts' && before==='  return Math.round(subtotalCents * 0.10);' &&
      after==='  return Math.round(subtotalCents * 0.15);';
  } catch { return false; }
}
