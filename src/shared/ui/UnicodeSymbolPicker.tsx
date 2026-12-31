import { useEffect, useState, type ReactNode } from "react";
import { Shapes, Search } from "lucide-react";
import { Button } from "./Button";
import { Popover, type PopoverTriggerProps } from "./Popover";
import { Input } from "./Input";
import en from "../localization/en.json";
import vi from "../localization/vi.json";
import catalog from "./unicode-symbols.generated.json";
import { readPreference, writePreference } from "./preferences";

const symbols = [
  ['○','circle round hình tròn'],['●','filled circle tròn đặc'],['◯','large circle tròn lớn'],
  ['□','square vuông'],['■','filled square vuông đặc'],['▭','rectangle chữ nhật'],['▯','vertical rectangle chữ nhật đứng'],
  ['△','triangle tam giác'],['▲','filled triangle tam giác đặc'],['▽','down triangle tam giác ngược'],
  ['◇','diamond rhombus hình thoi'],['◆','filled diamond thoi đặc'],['☆','star ngôi sao'],['★','filled star sao đặc'],
  ['×','multiply times nhân'],['÷','divide chia'],['·','multiplication dot nhân chấm'],['±','plus minus cộng trừ'],
  ['−','minus trừ'],['=','equals bằng'],['≠','not equal khác'],['≤','less equal nhỏ hơn bằng'],['≥','greater equal lớn hơn bằng'],
  ['<','less nhỏ hơn'],['>','greater lớn hơn'],['≈','approximately xấp xỉ'],['∞','infinity vô cực'],
  ['√','square root căn'],['π','pi'],['°','degree độ'],['∠','angle góc'],['⊥','perpendicular vuông góc'],['∥','parallel song song'],
  ['½','half phân nửa'],['¼','quarter một phần tư'],['¾','three quarters ba phần tư'],['²','squared bình phương'],['³','cubed lập phương'],
  ['→','right arrow mũi tên phải'],['←','left arrow mũi tên trái'],['↑','up arrow lên'],['↓','down arrow xuống'],['↔','both arrow hai chiều'],
];
const categoryOf = (symbol: string) => '○●◯□■▭▯△▲▽◇◆☆★'.includes(symbol) ? 'shapes'
  : '½¼¾²³'.includes(symbol) ? 'fractions' : '→←↑↓↔'.includes(symbol) ? 'arrows' : 'maths';
const aliases = new Map(symbols.map(([symbol, words]) => [symbol, words]));
const allSymbols = catalog.symbols.map(([symbol, name, category]) => [symbol,
  `${name} ${aliases.get(symbol) ?? ''} U+${symbol.codePointAt(0)!.toString(16).toUpperCase()}`,
  aliases.has(symbol) ? categoryOf(symbol) : category]);
const translatedTerms: Record<string, string> = {
  'lục giác': 'hexagon', 'ngũ giác': 'pentagon', 'tròn': 'circle', 'vuông': 'square',
  'tam giác': 'triangle', 'chữ nhật': 'rectangle', 'mũi tên': 'arrow', 'ngôi sao': 'star',
  'nhân': 'multiplication', 'chia': 'division', 'vô cực': 'infinity', 'tích phân': 'integral',
};
export function UnicodeSymbolPicker({ onInsert, onCapture, renderTrigger }: {
  onInsert(symbol: string): void;
  onCapture(): void;
  /** Replaces the picker's own icon button, e.g. to open it from a menu item. */
  renderTrigger?(props: PopoverTriggerProps): ReactNode;
}) {
  const recentKey = 'unicode-symbols:recent';
  const loadRecent = () => {
    const stored = readPreference<unknown>(recentKey, []);
    return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string').slice(0, 30) : [];
  };
  const [recent, setRecent] = useState(loadRecent);
  useEffect(() => {
    const refresh = () => setRecent(loadRecent());
    window.addEventListener('getgo-symbol-recents', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('getgo-symbol-recents', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const insert = (symbol: string) => {
    writePreference(recentKey, [symbol, ...loadRecent().filter(value => value !== symbol)].slice(0, 30));
    window.dispatchEvent(new Event('getgo-symbol-recents'));
    onInsert(symbol);
  };
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(60);
  const query = translatedTerms[search.trim().toLocaleLowerCase()] ?? search.trim().toLocaleLowerCase();
  const label = `${en.quizCompare.symbolPicker} / ${vi.quizCompare.symbolPicker}`;
  return <Popover label={label} width={300} trigger={props => renderTrigger ? renderTrigger(props) :
    <Button {...props} variant="icon" icon={<Shapes size={16} />} title={label}
      aria-label={label} onMouseDown={onCapture} onFocus={onCapture} />
  }>{({ close }) => <div className="unicode-symbol-picker">
    <Input autoFocus type="search" className="unicode-symbol-search" leftIcon={<Search size={16} />}
      aria-label={`${en.quizCompare.symbolSearch} / ${vi.quizCompare.symbolSearch}`}
      placeholder={`${en.quizCompare.symbolSearch} / ${vi.quizCompare.symbolSearch}`}
      value={search} onChange={event => { setSearch(event.target.value); setLimit(60); }} />
    <div className="unicode-symbol-sections">{(['recent', 'common', 'shapes', 'maths', 'fractions', 'arrows', 'other'] as const).map(category => {
      const pool = category === 'recent' ? recent.flatMap(value => allSymbols.filter(([symbol]) => symbol === value)) : allSymbols;
      const matches = pool.filter(([symbol, words, group]) =>
        (category === 'recent' || (category === 'common' ? '○●□■△▲⬡⬢×÷±−=≠≤≥½→'.includes(symbol) : group === category))
        && (symbol + ' ' + words).toLocaleLowerCase().includes(query));
      if (!matches.length) return null;
      const heading = category === 'recent'
        ? `${en.quizCompare.symbolRecent} / ${vi.quizCompare.symbolRecent}` : category === 'common'
        ? `${en.quizCompare.symbolCommon} / ${vi.quizCompare.symbolCommon}`
        : `${en.quizCompare.symbolCategories[category]} / ${vi.quizCompare.symbolCategories[category]}`;
      return <section key={category} aria-label={heading}>
        <h3>{heading}</h3>
        <div className="unicode-symbol-grid">{matches.slice(0, limit).map(([symbol, words]) =>
          <Button key={symbol} variant="outline" title={words} aria-label={words} onClick={() => {
            close(false); insert(symbol);
          }}>{symbol}</Button>)}</div>
        {matches.length > limit && <Button variant="outline" onClick={() => setLimit(value => value + 120)}>
          {en.quizCompare.symbolMore} / {vi.quizCompare.symbolMore}
        </Button>}
      </section>;
    })}</div>
  </div>}</Popover>;
}
