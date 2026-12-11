#!/usr/bin/env python3
"""Build the bundled GetGo symbol fonts and their coverage list.

Quiz text is shown on web, iOS, Android, Windows and macOS. System fonts differ per platform,
so every symbol the editor offers must come from fonts that every app bundles. This script
subsets the free Noto fonts (SIL Open Font License) down to the Unicode symbols the picker
lists, writes TTF (for native apps) and WOFF2 (for web) files, and writes coverage.json,
which scripts/generate-unicode-symbols.mjs uses to keep the picker to covered symbols.

Needs: python3 with `pip install fonttools brotli`, and network access to github.com.
Run:   python3 scripts/build-symbol-fonts.py && node scripts/generate-unicode-symbols.mjs
"""
import json, pathlib, tempfile, unicodedata as u, urllib.request
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/renderer/fonts/symbols'
SOURCE = 'https://raw.githubusercontent.com/google/fonts/main/ofl/'
# Order matters: a codepoint goes to the first font that has it, and apps list the fonts in this order.
FONTS = [
  ('NotoSansSymbols', 'notosanssymbols/NotoSansSymbols%5Bwght%5D.ttf', {'wght': 400}),
  ('NotoSansSymbols2', 'notosanssymbols2/NotoSansSymbols2-Regular.ttf', None),
  ('NotoSansMath', 'notosansmath/NotoSansMath-Regular.ttf', None),
  ('NotoSans', 'notosans/NotoSans%5Bwdth,wght%5D.ttf', {'wght': 400, 'wdth': 100}),
]

def catalog_codepoints():
  """The same selection as scripts/generate-unicode-symbols.mjs, minus ASCII (every font has it)."""
  result = set()
  for cp in range(0x80, 0x110000):
    c = chr(cp); kind = u.category(c)
    if u.name(c, '') and (kind.startswith('S') or kind == 'No' or (0x370 <= cp <= 0x3ff and kind.startswith('L'))):
      result.add(cp)
  return result

def ranges(codepoints):
  items, start, prev = [], None, None
  for cp in sorted(codepoints):
    if start is None: start = prev = cp
    elif cp == prev + 1: prev = cp
    else: items.append([start, prev]); start = prev = cp
  if start is not None: items.append([start, prev])
  return items

def main():
  OUT.mkdir(parents=True, exist_ok=True)
  wanted, coverage = catalog_codepoints(), []
  with tempfile.TemporaryDirectory() as tmp:
    for name, path, axes in FONTS:
      source = pathlib.Path(tmp) / f'{name}.ttf'
      urllib.request.urlretrieve(SOURCE + path, source)
      font = TTFont(source)
      if axes: font = instancer.instantiateVariableFont(font, axes)
      codepoints = wanted & set(font.getBestCmap())
      wanted -= codepoints
      options = subset.Options(); options.layout_features = ['*']; options.name_IDs = ['*']; options.notdef_outline = True
      subsetter = subset.Subsetter(options); subsetter.populate(unicodes=codepoints); subsetter.subset(font)
      font.flavor = None; font.save(OUT / f'{name}-Regular.ttf')
      font.flavor = 'woff2'; font.save(OUT / f'{name}-Regular.woff2')
      coverage.append({'family': font['name'].getBestFamilyName(), 'file': f'{name}-Regular', 'ranges': ranges(codepoints)})
      print(f'{name}: {len(codepoints)} symbols')
    urllib.request.urlretrieve(SOURCE + 'notosans/OFL.txt', OUT / 'OFL.txt')
  (OUT / 'coverage.json').write_text(json.dumps({'unicodeVersion': u.unidata_version, 'fonts': coverage}, separators=(',', ':')) + '\n')

if __name__ == '__main__': main()
