# @shiodome47/review-export

日ごとの気づきや練習記録をこの端末で書き出す部品です。外部 API や AI への自動送信はありません。

- selectReports(days, filter) は期間・お気に入り・項目で選びます。各日は day、total、star、items（練習とメモ）、fields（見出しと本文の組）で渡します。接続情報や記録オブジェクト全体を渡す必要はありません。
- reviewText(title, range, days, markdown) と download(name, content, type) は React なしで使えます。原文の改行を保ちます。
- React 18/19 では /react の JournalFields、useReviewPeriod(day)、useReviewExport({ title, range, days, file, notify }) が使えます。日付は YYYY-MM-DD、週は月〜日です。期間の controls、favorite、出力の controls、print を対応する場所に配置します。
- print の .printOnly を通常時に非表示にし、印刷時はその内容だけを表示してください。用紙は A4 と A5。任意の images はローカルの PNG、JPEG、WebP の data URL と alt を渡してください。画像は初期設定で除外し、印刷で選んだときだけ扱います。
- 書き出す項目は利用者が選べます。端末間の同期、記録の下書き、バックアップは呼び出し側で扱います。
