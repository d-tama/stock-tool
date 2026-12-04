// 毎朝の仮想売買（練習用）。実際の発注は一切しない。
// 使い方: node trader/run.js [--dry] [--state <path>]
//   --dry   結果を表示するだけで state を書き換えない
//   --config <path>  設定ファイルを差し替える（検証用）
// 売買の決め方：直近の確定した日足の終値で既存の総合判定（quickVerdict）を計算し、その終値で約定したことにする。
const fs = require('fs');
const path = require('path');
const { quickVerdict } = require('./indicators');

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const si = args.indexOf('--state');
const STATE_PATH = si >= 0 ? path.resolve(args[si + 1]) : path.join(__dirname, '..', 'public', 'paper', 'state.json');
const ci = args.indexOf('--config');
const cfg = JSON.parse(fs.readFileSync(ci >= 0 ? path.resolve(args[ci + 1]) : path.join(__dirname, 'config.json'), 'utf8'));

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jstDate = ms => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

// 日足（確定したものだけ）。今日（日本時間）の足は場中の途中値かもしれないので使わない
async function fetchDaily(symbol){
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`;
  let lastErr;
  for(let i = 0; i < 3; i++){
    try{
      const r = await fetch(url, { headers: HEADERS });
      if(r.status === 429 || r.status >= 500){ lastErr = new Error('HTTP ' + r.status); await sleep(500 * (i + 1)); continue; }
      if(!r.ok) throw new Error('HTTP ' + r.status);
      const res = (await r.json())?.chart?.result?.[0];
      if(!res) throw new Error('no data');
      const ts = res.timestamp || [], cl = res.indicators?.quote?.[0]?.close || [];
      const today = jstDate(Date.now());
      const dates = [], closes = [];
      for(let k = 0; k < ts.length; k++){
        if(cl[k] == null) continue;
        const d = jstDate(ts[k] * 1000);
        if(d >= today) continue;
        dates.push(d); closes.push(cl[k]);
      }
      if(closes.length < 30) throw new Error('too few bars');
      return { dates, closes };
    }catch(e){ lastErr = e; if(i < 2) await sleep(500 * (i + 1)); }
  }
  throw lastErr;
}

function loadState(){
  if(fs.existsSync(STATE_PATH)) return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  return { version: 1, currency: cfg.currency, initialCash: cfg.initialCash, cash: cfg.initialCash,
           positions: {}, trades: [], history: [], signals: {}, lastProcessedDate: null, updatedAt: null };
}

async function main(){
  const state = loadState();
  const results = await Promise.allSettled(cfg.symbols.map(s => fetchDaily(s.symbol)));
  const data = {}, errors = {};
  results.forEach((r, i) => { const s = cfg.symbols[i].symbol; if(r.status === 'fulfilled') data[s] = r.value; else errors[s] = String(r.reason?.message || r.reason); });
  if(!Object.keys(data).length){ console.error('全銘柄の取得に失敗:', errors); process.exit(1); }

  const asOf = Object.values(data).map(d => d.dates[d.dates.length - 1]).sort().pop();
  if(state.lastProcessedDate && asOf <= state.lastProcessedDate){
    console.log(`新しい日足がありません（最新 ${asOf}、処理済み ${state.lastProcessedDate}）。何もしません。`);
    return;
  }

  const fee = v => Math.round(v * cfg.feeRate);
  const today = [];
  const signals = {};
  const price = {};
  for(const { symbol, name } of cfg.symbols){
    const d = data[symbol];
    if(!d){ signals[symbol] = { name, error: errors[symbol] }; continue; }
    const last = d.dates[d.dates.length - 1];
    const v = quickVerdict(d.closes, cfg.maDays);
    price[symbol] = Math.round(d.closes[d.closes.length - 1] * 100) / 100;
    signals[symbol] = { name, date: last, price: price[symbol], score: v?.score ?? null, text: v?.text ?? 'データ不足', rsi: v?.rsi != null ? Math.round(v.rsi * 10) / 10 : null, stale: last !== asOf };
  }

  // 1) 売り：過熱注意（スコアが sellScore 以下）か、取得単価から stopLossPct% 下がったら全部売る
  for(const [symbol, pos] of Object.entries(state.positions)){
    const sg = signals[symbol];
    if(!sg || sg.error || sg.stale) continue;
    const loss = (sg.price / pos.avgPrice - 1) * 100;
    const reason = loss <= -cfg.stopLossPct ? `損切り（${loss.toFixed(1)}%）` : (sg.score != null && sg.score <= cfg.sellScore) ? `過熱注意（スコア ${sg.score}）` : null;
    if(!reason) continue;
    const amount = pos.shares * sg.price, f = fee(amount);
    state.cash += amount - f;
    today.push({ date: asOf, symbol, name: sg.name, side: 'sell', shares: pos.shares, price: sg.price, fee: f, reason, pnl: Math.round((sg.price - pos.avgPrice) * pos.shares - f) });
    delete state.positions[symbol];
  }

  // 2) 買い：注目（スコアが buyScore 以上）で未保有の銘柄を、スコアの高い順に。1銘柄の予算は 初期資金 / maxPositions
  const budgetEach = cfg.initialCash / cfg.maxPositions;
  const cands = Object.entries(signals)
    .filter(([s, g]) => !g.error && !g.stale && g.score != null && g.score >= cfg.buyScore && !state.positions[s])
    .sort((a, b) => b[1].score - a[1].score);
  for(const [symbol, sg] of cands){
    if(Object.keys(state.positions).length >= cfg.maxPositions) break;
    const budget = Math.min(state.cash, budgetEach);
    const shares = Math.floor(budget / (sg.price * (1 + cfg.feeRate)) / cfg.lotSize) * cfg.lotSize;
    if(shares <= 0) continue;
    const amount = shares * sg.price, f = fee(amount);
    state.cash -= amount + f;
    state.positions[symbol] = { name: sg.name, shares, avgPrice: sg.price, boughtDate: asOf };
    today.push({ date: asOf, symbol, name: sg.name, side: 'buy', shares, price: sg.price, fee: f, reason: `注目（スコア ${sg.score}）` });
  }

  // 3) 評価額（取得できなかった銘柄は取得単価で評価）
  let holdings = 0;
  for(const [symbol, pos] of Object.entries(state.positions)) holdings += pos.shares * (price[symbol] ?? pos.avgPrice);
  const equity = Math.round(state.cash + holdings);
  state.cash = Math.round(state.cash);
  state.trades.push(...today);
  state.history.push({ date: asOf, equity, cash: state.cash });
  state.signals = signals;
  state.errors = errors;
  state.lastProcessedDate = asOf;
  state.updatedAt = new Date().toISOString();
  state.config = { maxPositions: cfg.maxPositions, buyScore: cfg.buyScore, sellScore: cfg.sellScore, stopLossPct: cfg.stopLossPct, lotSize: cfg.lotSize, feeRate: cfg.feeRate };

  console.log(`${asOf} 分 ／ 売買 ${today.length} 件 ／ 評価額 ${equity.toLocaleString()} 円（現金 ${state.cash.toLocaleString()} 円）`);
  today.forEach(t => console.log(`  ${t.side === 'buy' ? '買' : '売'} ${t.name} ${t.shares}株 @${t.price}  ${t.reason}`));
  if(Object.keys(errors).length) console.log('  取得できなかった銘柄:', errors);
  if(DRY){ console.log('(--dry: 保存しません)'); return; }
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + '\n');
  console.log('保存:', STATE_PATH);
}

main().catch(e => { console.error(e); process.exit(1); });
