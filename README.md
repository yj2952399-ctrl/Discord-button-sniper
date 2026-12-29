# Discord Button Sniper

Discord のボタンを、メッセージ投稿と同時に最速で自動押下するツール。
Cloudflare Workers + Durable Objects 上で動作し、設定はすべて Web UI から行う。

## 仕組み

- Durable Object がユーザートークンで Gateway v10 に常時接続（無圧縮）
- `MESSAGE_CREATE` 受信 → components を走査 → 一致した瞬間に `POST /interactions` を送信
- `INTERACTION_CREATE` 待ちではないため、他クライアントより先に送れる
- トークンは AES-GCM で暗号化して保存

## セットアップ

```bash
npm install
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SECRET
npm run deploy
