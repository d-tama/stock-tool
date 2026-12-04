// public/index.html の指標計算・quickVerdict と同じ基準の移植（画面の判定と食い違わないように）
function sma(arr, period){
  const out = new Array(arr.length).fill(null);
  let sum = 0;
  for(let i = 0; i < arr.length; i++){
    sum += arr[i];
    if(i >= period) sum -= arr[i - period];
    if(i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function ema(arr, period){
  const out = new Array(arr.length).fill(null);
  const k = 2 / (period + 1);
  let prev = null, sum = 0, count = 0;
  for(let i = 0; i < arr.length; i++){
    if(arr[i] == null) continue;
    if(prev == null){
      sum += arr[i]; count++;
      if(count === period){ prev = sum / period; out[i] = prev; }
    } else {
      prev = arr[i] * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

function rsi(closes, period = 14){
  const out = new Array(closes.length).fill(null);
  if(closes.length <= period) return out;
  let gains = 0, losses = 0;
  for(let i = 1; i <= period; i++){
    const diff = closes[i] - closes[i - 1];
    if(diff >= 0) gains += diff; else losses -= diff;
  }
  let avgGain = gains / period, avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
  for(let i = period + 1; i < closes.length; i++){
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
  }
  return out;
}

function bollinger(closes, period = 20, mult = 2){
  const mid = sma(closes, period);
  const upper = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);
  let sum = 0, sumSq = 0;
  for(let i = 0; i < closes.length; i++){
    sum += closes[i]; sumSq += closes[i] * closes[i];
    if(i >= period){ sum -= closes[i - period]; sumSq -= closes[i - period] * closes[i - period]; }
    if(i >= period - 1 && mid[i] != null){
      const mean = sum / period;
      const sd = Math.sqrt(Math.max(0, sumSq / period - mean * mean));
      upper[i] = mid[i] + mult * sd;
      lower[i] = mid[i] - mult * sd;
    }
  }
  return { mid, upper, lower };
}

function macd(closes, fast = 12, slow = 26, signalPeriod = 9){
  const emaFast = ema(closes, fast);
  const emaSlow = ema(closes, slow);
  const macdLine = closes.map((_, i) => (emaFast[i] != null && emaSlow[i] != null) ? emaFast[i] - emaSlow[i] : null);
  const signalLine = ema(macdLine, signalPeriod);
  return { macdLine, signalLine };
}

// 日足の終値だけから 5 指標を判定。score = 注目側の数 - 過熱側の数（2以上で「注目」、-2以下で「過熱注意」）
function quickVerdict(closes, maDays = [25, 75, 200]){
  const n = closes.length - 1;
  if(n < 30) return null;
  const p = closes[n];
  const m25 = sma(closes, maDays[0])[n], m75 = sma(closes, maDays[1])[n], m200 = sma(closes, maDays[2])[n];
  const r = rsi(closes, 14)[n];
  const bb = bollinger(closes, 20, 2);
  const up = bb.upper[n], lo = bb.lower[n];
  const md = macd(closes), mc = md.macdLine[n], sg = md.signalLine[n];
  const cls = [];
  cls.push(m200 && m75 && p > m25 && m25 > m75 && m75 > m200 ? 'buy' : m200 && m75 && p < m25 && m25 < m75 && m75 < m200 ? 'sell' : 'neutral');
  cls.push(r < 30 ? 'buy' : r > 70 ? 'sell' : 'neutral');
  const pb = (up != null && lo != null && up !== lo) ? (p - lo) / (up - lo) : null;
  cls.push(pb == null ? 'neutral' : pb < 0 ? 'buy' : pb > 1 ? 'sell' : 'neutral');
  cls.push(mc != null && sg != null && mc > sg && mc > 0 ? 'buy' : mc != null && sg != null && mc < sg && mc < 0 ? 'sell' : 'neutral');
  const dist = m200 ? (p - m200) / m200 * 100 : null;
  cls.push(dist == null ? 'neutral' : dist < -8 ? 'buy' : dist > 12 ? 'sell' : 'neutral');
  const score = cls.filter(c => c === 'buy').length - cls.filter(c => c === 'sell').length;
  const text = score >= 2 ? '注目' : score <= -2 ? '過熱注意' : '様子見';
  return { score, text, cls, rsi: r };
}

module.exports = { sma, ema, rsi, bollinger, macd, quickVerdict };
