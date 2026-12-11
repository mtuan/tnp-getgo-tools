# GetGo symbol fonts

Quiz text is shown on web, iOS, Android, Windows and macOS, and each platform ships different
system fonts. A symbol that draws on one device can be an empty box on another. To avoid that,
the Tools symbol picker offers **only** symbols drawn by the fonts in this folder, and every app
that shows quiz text must bundle these same fonts.

| File (TTF for native, WOFF2 for web) | CSS family name used by Tools | Symbols |
| --- | --- | --- |
| `NotoSansSymbols-Regular` | `Noto Sans Symbols` | 742 |
| `NotoSansSymbols2-Regular` | `Noto Sans Symbols 2` | 2537 |
| `NotoSansMath-Regular` | `Noto Sans Math` | 1121 |
| `NotoSans-Regular` (symbols only, e.g. ⅓ ⁴ ₂ ₫ №) | `GetGo Noto Sans Symbols` | 249 |

The files are subsets of Google's Noto fonts that hold only symbol characters (no letters or
digits), so they can sit in a font stack without changing how normal text looks. They are free
under the SIL Open Font License (`OFL.txt`, ship it alongside). `coverage.json` lists, for each
file, the exact codepoint ranges it covers. ASCII is never in these files: every font has it.

## Using them in another app

- **Web and Capacitor (web, iOS, Android from one web build):** copy the `.woff2` files, add the
  same `@font-face` rules as the top of `src/renderer/styles.css`, and append the four family
  names to the quiz text font stack, after the main text font and before `sans-serif`, e.g.
  `font-family: Nunito, system-ui, "Noto Sans Symbols", "Noto Sans Symbols 2", "Noto Sans Math", "GetGo Noto Sans Symbols", sans-serif;`
- **React Native / Expo:** copy the `.ttf` files and load them with `useFonts`. React Native
  has no font stack: one `<Text>` gets one `fontFamily`, and missing characters fall back to the
  system font. Split quiz text into runs by codepoint using `coverage.json`, and wrap each symbol
  run in a nested `<Text style={{ fontFamily }}>` for the font that covers it.
- **Anything else (native Windows, PDF export, images):** embed the `.ttf` files and use the
  same fallback order, or choose the font per character with `coverage.json`.

Colour emoji and anything not in `coverage.json` is not guaranteed. Insert it as an image or SVG.

## Rebuilding

Run this when the Noto fonts or the Unicode version change. It needs `pip install fonttools brotli`.

```bash
python3 scripts/build-symbol-fonts.py && node scripts/generate-unicode-symbols.mjs
```

The first command downloads the fonts, subsets them, and rewrites this folder. The second one
rebuilds the picker list (`src/shared/ui/unicode-symbols.generated.json`) from `coverage.json`.
