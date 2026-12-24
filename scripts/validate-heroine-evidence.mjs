// Receipt template ONLY: this does not review video, measure a browser or
// approve a candidate. Fill only from independent real tests and human QA.
// Usage: node scripts/validate-heroine-evidence.mjs candidate/master/manifest.json > candidate/master/qa.json
import {heroineEvidenceTemplate} from './validate-heroine.mjs';
try {
  const [manifest,...extra]=process.argv.slice(2);
  if(!manifest||extra.length)throw Error('usage: node scripts/validate-heroine-evidence.mjs <manifest.json>');
  console.log(JSON.stringify(await heroineEvidenceTemplate(manifest),null,2));
}catch(e){console.error(e.message);process.exitCode=1;}
