import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

// Use the platform Unicode database, including official searchable names.
const data = execFileSync('python3', ['-c', `
import unicodedata as u,json
result=[]
for cp in range(0x110000):
 c=chr(cp); name=u.name(c,''); kind=u.category(c)
 if not name or not (kind.startswith('S') or kind=='No' or (0x370<=cp<=0x3ff and kind.startswith('L'))): continue
 category='shapes' if any(w in name for w in ['CIRCLE','SQUARE','TRIANGLE','RECTANGLE','HEXAGON','PENTAGON','DIAMOND','LOZENGE','STAR','POLYGON']) else 'arrows' if 'ARROW' in name else 'fractions' if any(w in name for w in ['FRACTION','SUPERSCRIPT','SUBSCRIPT']) else 'maths' if kind=='Sm' or 0x370<=cp<=0x3ff else 'other'
 result.append([c,name.lower(),category])
print(json.dumps({'unicodeVersion':u.unidata_version,'symbols':result},ensure_ascii=False,separators=(',',':')))
`], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
writeFileSync(new URL('../src/shared/ui/unicode-symbols.generated.json', import.meta.url), data);
console.log(`Generated ${JSON.parse(data).symbols.length} named Unicode symbols`);
