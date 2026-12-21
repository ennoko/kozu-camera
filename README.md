# 構図ガイドカメラ(Web版)

撮る前に、矢印と目標の枠で構図へ誘導するカメラ。iPhoneのSafariで開き、ホーム画面に追加して使う。

- 判定はすべて端末の中で行い、カメラの映像や写真は外に送らない(Content-Security-Policy で外への通信を止めている)
- 場面と構図などの中身は `js/data.js`、判定の仕組みは `js/guide.js`
- 物・顔の検出: [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe)(Apache License 2.0、`vendor/mediapipe/LICENSE`)
