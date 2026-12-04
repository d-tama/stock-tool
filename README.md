# stock-tool

株価チャートとテクニカル指標を確認できるローカルWebツールです。

## Features

- Yahoo Financeの公開データを使った株価チャート表示
- 銘柄検索
- 移動平均、RSI、MACD、ボリンジャーバンドなどの指標表示
- PER、PBR、配当利回りなどのファンダメンタル情報表示
- ウォッチリストと比較表示

## Requirements

- Node.js 18 or later

## Setup

```bash
npm install
npm start
```

起動後、ブラウザで `http://localhost:3300` を開きます。

## Deploy to Vercel

VercelでこのリポジトリをImportします。

- Framework Preset: Other
- Build Command: 空欄のままでOK
- Output Directory: 空欄のままでOK
- Install Command: `npm install`

デプロイ後に発行されるURLをスマホで開けます。

## AI仮想売買（練習用）

架空のお金で毎朝の売買を記録します。実際の発注は一切しません。

- `trader/run.js` が、画面の「総合判定」と同じ基準（`trader/indicators.js`）で固定リストの銘柄を判定し、仮想の売買を行います。
- 銘柄・初期資金・売買のしきい値は `trader/config.json` で変えられます。
- 結果は `public/paper/state.json` に保存され、`/paper/` で見られます（画面右上の「AI仮想売買」ボタン）。
- 前日までの確定した終値で約定したものとして計算します。同じ日の再実行は何もしません。

```bash
node trader/run.js --dry   # 保存せず結果だけ表示
node trader/run.js         # 実行して state.json を更新
```

## Notes

このツールは投資判断を保証するものではありません。表示される情報は参考用途として扱ってください。
