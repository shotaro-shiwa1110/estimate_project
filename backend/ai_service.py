import anthropic
import json
import re
from typing import Optional

client = anthropic.Anthropic()

SYSTEM_PROMPT = """あなたはWebサイト制作の見積もりアシスタントです。
作業指示書を読み、作業項目を日本語で分解し、各項目の見積もり金額を提案します。

以下のJSON形式のみで返答してください（説明文は不要）:
{
  "items": [
    {
      "item_name": "作業名（短く明確に）",
      "description": "作業の詳細説明",
      "quantity": 数量（数値）,
      "unit": "単位（式/時間/ページ/個 など）",
      "unit_price": 単価（円、整数）,
      "total_price": 合計（円、整数）
    }
  ],
  "notes": "見積もりに関する補足コメント（あれば）"
}

価格の目安（日本のWeb制作相場）:
- デザイン（ページ/画面）: 15,000〜50,000円/ページ
- HTML/CSSコーディング: 10,000〜30,000円/ページ
- WordPressカスタマイズ: 20,000〜80,000円
- JavaScript実装: 15,000〜50,000円/機能
- レスポンシブ対応: 5,000〜20,000円/ページ
- バナー作成: 3,000〜15,000円/枚
- 軽微な修正（テキスト変更等）: 3,000〜10,000円
- ページ追加（既存デザイン流用）: 5,000〜20,000円
- SEO対策: 10,000〜50,000円
- お問い合わせフォーム実装: 15,000〜30,000円
- サーバー設定・移行: 10,000〜50,000円

クライアントの過去の料金情報が提供された場合はそれを優先してください。"""


def extract_json(text: str) -> dict:
    text = text.strip()
    match = re.search(r'\{[\s\S]*\}', text)
    if match:
        return json.loads(match.group())
    return json.loads(text)


def analyze_work_instruction(
    instruction_text: str,
    client_pricing: Optional[list] = None,
    past_estimates: Optional[list] = None,
) -> dict:
    context_parts = [f"【作業指示書】\n{instruction_text}"]

    if client_pricing:
        pricing_info = "\n".join(
            f"- {p['item_name']}: {p['unit_price']:,}円" for p in client_pricing
        )
        context_parts.append(f"【このクライアントの過去の単価実績】\n{pricing_info}")

    if past_estimates:
        history = []
        for est in past_estimates[:5]:
            history.append(f"・{est['item_name']}: {est['unit_price']:,}円/件")
        context_parts.append(f"【過去の見積もり実績（参考）】\n" + "\n".join(history))

    user_message = "\n\n".join(context_parts)

    message = client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=2000,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": user_message}],
    )

    return extract_json(message.content[0].text)


def generate_client_message(
    client_name: str,
    items: list,
    total: int,
    notes: str = "",
) -> str:
    items_text = "\n".join(
        f"・{item['item_name']}: {item['total_price']:,}円"
        + (f"（{item['quantity']}{item['unit']} × {item['unit_price']:,}円）"
           if item['quantity'] != 1 else "")
        for item in items
    )

    prompt = f"""以下の見積もり内容をもとに、クライアント（{client_name}）へ送るメッセージを作成してください。

【見積もり内容】
{items_text}

合計: {total:,}円（税別）

【補足】{notes if notes else "なし"}

要件:
- 丁寧で誠実なビジネスメール文体
- 作業内容の説明を簡潔に
- 価格の妥当性を自然に説明
- 質問や相談を歓迎する一言を添える
- 署名なしで本文のみ
- 200〜400字程度"""

    message = client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=800,
        messages=[{"role": "user", "content": prompt}],
    )

    return message.content[0].text.strip()
