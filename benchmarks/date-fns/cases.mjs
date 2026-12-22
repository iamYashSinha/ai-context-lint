import {parse} from './src/parse/index.ts';
import {deAT} from './src/locale/de-AT/index.ts';
import {de} from './src/locale/de/index.ts';
let failures=0;
for (const [name,locale,text,m,d] of [
 ['issue',deAT,'16. Jänner',0,16],['capitalized',deAT,'06. JÄNNER',0,6],['lowercase',deAT,'31. jänner',0,31],['German',de,'16. Januar',0,16],['alternate',deAT,'16. Januar',0,16],['March',deAT,'04. März',2,4],['invalid day',deAT,'32. Jänner',null],['invalid month',deAT,'16. XYZ',null],['February',deAT,'28. Februar',1,28]]) {
 const result=parse(text,'dd. MMMM',new Date(2026,5,1),{locale});
 const ok=m===null?isNaN(+result):+result===+new Date(2026,m,d);
 if (!ok) failures++;
 console.log(name,ok?'pass':'FAIL');
}
console.log('Failures',failures);
process.exitCode=Number(failures>0);
