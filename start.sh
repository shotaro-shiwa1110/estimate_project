#!/bin/bash
# 見積もりアシスタント 起動スクリプト
cd "$(dirname "$0")/backend"

if [ -z "$ANTHROPIC_API_KEY" ]; then
  echo "エラー: ANTHROPIC_API_KEY が設定されていません"
  echo "export ANTHROPIC_API_KEY='your-key' を実行してから再度起動してください"
  exit 1
fi

echo "起動中: http://localhost:8000"
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
