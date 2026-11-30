# Klein-TTS X1.5 Pro 命令行工具

通过 Klein ML 的 Node.js SDK 和 ONNX Runtime 在本机 CPU 合成语音，输出 24 kHz 单声道 WAV。模型支持英语（美式和英式）、西班牙语、法语和意大利语。中文语音不在模型的支持范围内。[官方模型卡](https://huggingface.co/klein-ml/Klein-TTS-X1.5-Pro)

## 安装

需要 Node.js 22.12 或更高版本，以及 pnpm 12。

```sh
pnpm install --frozen-lockfile
```

首次合成会从 Hugging Face 下载约 51 MB 的 Pro 模型并缓存到项目的 `.cache/klein-tts/`，下载后可离线合成。文本在本机处理，无需 API 密钥。[官方 Node.js SDK](https://www.npmjs.com/package/@kleinml/kleintts)

## 统一语音测试

[打开网页版试听对照表](https://scfido.github.io/LearnThenWatch-TTS/)

使用同一套文本比较不同模型的发音。每个模型默认生成 24 条英式和 24 条美式音频，试听文件写入 `test-audio/<模型 ID>`。仓库已包含下表的试听文件。复测需要 Node.js 22.12 或更高版本，并在项目根目录的 `.env` 中配置与百炼业务空间同地域的 `DASHSCOPE_API_KEY`、`SFM_WORKSPACE_ID` 和 `SFM_REGION`，可从 `.env.example` 复制。

```powershell
node src/tts-test.js --model qwen-audio-3.1-tts-next
node src/tts-test.js --model qwen-audio-3.1-tts-flash
```

先试一条可用 `--case 1-01`，只跑一组可用 `--group 2`，只跑一个口音可用 `--accent en-gb`。加 `--dry-run` 可查看将发送的文本和口音。重跑会复用已有文件。更改文本、音色或合成设置后，加 `--force` 重新生成，或用 `--output <目录>` 保存另一版以供对照。也可以通过 `pnpm tts:test` 运行。

Next 使用 `.env` 中的音色描述和参考音频。Flash 默认使用英式 `Emily_v3.1` 和美式 `Abby_v3.1`。可用 `--voice-en-gb` 和 `--voice-en-us` 覆盖。测试其他千问 Plus 或 Flash 模型时，传入该模型支持的音色 ID。

| 组别 | 听什么 |
| --- | --- |
| 1 · 孤立单词和短语 | 每条单独生成，听首尾音有没有丢失、多读或截断。`all kinds of` 重点听词间连读和 `of` 的收尾。 |
| 2 · 英美发音差异 | 用同一段词表对比两种口音的元音、重音和读法。 |
| 3 · 相似单词辨识度 | 每对单独生成，听相近的元音或辅音能否分辨。 |
| 4 · 句子完整性 | 每句单独生成，听漏词、重复和吞音。 |
| 5 · 真人自然度 | 整段生成，听语气、节奏、重音和停顿。 |

### 试听对照表

点击表中的「英」或「美」打开对应的 MP3。

本地同页试听可以运行 `node src/build-pages.js`，然后用浏览器打开 `.cache/github-pages/index.html`。GitHub Pages 发布时会从同一张表生成页面和音频链接。

首次部署时，在仓库的 **Settings → Pages → Source** 选择 **GitHub Actions**，再运行 **Deploy TTS listening page**。之后推送试听表或音频的更新时会自动发布。

<!-- tts-test-cases -->

| 编号 | 测试原文 | Next | Flash |
| --- | --- | --- | --- |
| 1-01 | Apple. | [英](test-audio/qwen-audio-3.1-tts-next/1-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-01-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-01-en-us.mp3) |
| 1-02 | Book. | [英](test-audio/qwen-audio-3.1-tts-next/1-02-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-02-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-02-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-02-en-us.mp3) |
| 1-03 | Go. | [英](test-audio/qwen-audio-3.1-tts-next/1-03-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-03-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-03-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-03-en-us.mp3) |
| 1-04 | It. | [英](test-audio/qwen-audio-3.1-tts-next/1-04-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-04-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-04-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-04-en-us.mp3) |
| 1-05 | Three. | [英](test-audio/qwen-audio-3.1-tts-next/1-05-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-05-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-05-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-05-en-us.mp3) |
| 1-06 | School. | [英](test-audio/qwen-audio-3.1-tts-next/1-06-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-06-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-06-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-06-en-us.mp3) |
| 1-07 | World. | [英](test-audio/qwen-audio-3.1-tts-next/1-07-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-07-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-07-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-07-en-us.mp3) |
| 1-08 | Sixth. | [英](test-audio/qwen-audio-3.1-tts-next/1-08-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-08-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-08-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-08-en-us.mp3) |
| 1-09 | Clothes. | [英](test-audio/qwen-audio-3.1-tts-next/1-09-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-09-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-09-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-09-en-us.mp3) |
| 1-10 | Strength. | [英](test-audio/qwen-audio-3.1-tts-next/1-10-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-10-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-10-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-10-en-us.mp3) |
| 1-11 | all kinds of | [英](test-audio/qwen-audio-3.1-tts-next/1-11-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/1-11-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/1-11-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/1-11-en-us.mp3) |
| 2-01 | Tomato. Water. Banana. Dance. Can't. Glass. Bath. Car. Schedule. Vitamin. Mobile. Advertisement. | [英](test-audio/qwen-audio-3.1-tts-next/2-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/2-01-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/2-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/2-01-en-us.mp3) |
| 3-01 | Ship. Sheep. | [英](test-audio/qwen-audio-3.1-tts-next/3-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/3-01-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/3-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/3-01-en-us.mp3) |
| 3-02 | Live. Leave. | [英](test-audio/qwen-audio-3.1-tts-next/3-02-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/3-02-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/3-02-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/3-02-en-us.mp3) |
| 3-03 | Bed. Bad. | [英](test-audio/qwen-audio-3.1-tts-next/3-03-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/3-03-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/3-03-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/3-03-en-us.mp3) |
| 3-04 | Three. Tree. | [英](test-audio/qwen-audio-3.1-tts-next/3-04-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/3-04-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/3-04-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/3-04-en-us.mp3) |
| 3-05 | Full. Fool. | [英](test-audio/qwen-audio-3.1-tts-next/3-05-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/3-05-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/3-05-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/3-05-en-us.mp3) |
| 3-06 | Walk. Work. | [英](test-audio/qwen-audio-3.1-tts-next/3-06-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/3-06-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/3-06-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/3-06-en-us.mp3) |
| 4-01 | I have a red apple and a green apple. | [英](test-audio/qwen-audio-3.1-tts-next/4-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/4-01-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/4-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/4-01-en-us.mp3) |
| 4-02 | She goes to school every morning. | [英](test-audio/qwen-audio-3.1-tts-next/4-02-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/4-02-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/4-02-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/4-02-en-us.mp3) |
| 4-03 | There are three books on the table. | [英](test-audio/qwen-audio-3.1-tts-next/4-03-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/4-03-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/4-03-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/4-03-en-us.mp3) |
| 4-04 | I had a pen, but I had no paper. | [英](test-audio/qwen-audio-3.1-tts-next/4-04-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/4-04-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/4-04-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/4-04-en-us.mp3) |
| 4-05 | The little boy is reading a book under the tree. | [英](test-audio/qwen-audio-3.1-tts-next/4-05-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/4-05-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/4-05-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/4-05-en-us.mp3) |
| 5-01 | Good morning! Are you ready to learn some new English words today? Don't worry if you make a mistake. Take your time, listen carefully, and try again. You're doing a great job! | [英](test-audio/qwen-audio-3.1-tts-next/5-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-next/5-01-en-us.mp3) | [英](test-audio/qwen-audio-3.1-tts-flash/5-01-en-gb.mp3) · [美](test-audio/qwen-audio-3.1-tts-flash/5-01-en-us.mp3) |

<!-- /tts-test-cases -->

脚本直接读取上表的编号和原文。接入其他服务时，使用 `--model <模型 ID> --adapter <本地 .mjs 文件>`，并沿用上表。适配器导出 `createTts({ model, voices })` 并返回异步合成函数 `(text, { accent, category }) => Uint8Array`，返回值为 MP3 字节。`voices` 按 `en-gb` 和 `en-us` 传递命令行音色设置，`category` 为 `words` 或 `sentences`。适配器自行处理服务认证、限流和音色映射。

## 生成电视英语课程 MP3

需要带 `libmp3lame` 编码器的 FFmpeg。将其加入 `PATH`，或用 `--ffmpeg` 指定可执行文件。英式例句的音素由随项目安装的 eSpeak NG 生成。

```sh
pnpm course:audio --dry-run
pnpm course:audio
```

默认读取同级 `LearnThenWatch` 项目的课程表。可用 `--project /path/to/LearnThenWatch` 指定其他位置。命令为词和自然例句分别生成 Isabella 英式和 Sarah 美式 MP3，写入电视项目 `app/src/main/assets/audio` 下的 `en-gb` 和 `en-us`，每种口音下有 `words` 和 `sentences`。

命令先在 `.cache/course-audio` 合成并逐个测试解码，再写入目标项目。`audio/pronunciations.json` 记录每条课程的词句路径，路径相对 `assets`。课程表 `audio` 指向 Isabella 单词，旧的平铺词音频在写入新路径后清理。

可以用 `pnpm course:audio --stage-only` 先生成和校验，再用 `pnpm course:audio --publish-only` 写入目标项目。重新运行将复用已完成的临时 MP3；两次命令须使用相同的课程和模型。

## 使用

```sh
pnpm tts "Hello, this is Klein TTS." -o hello.wav
pnpm tts -i script.txt -v Isabella -s 0.95 -o script.wav
printf '%s\n' 'Bonjour, ceci est un court test.' | pnpm tts -i - -v Camille -o bonjour.wav
pnpm tts --list-voices
pnpm tts --help
```

文本文件使用 UTF-8 编码。省略 `-v` 时依次为 7 个美式英语音色和 4 个英式英语音色生成各自的 WAV。例如 `-o hello.wav` 会生成 `hello-Sarah.wav`、`hello-Lyra.wav` 等 11 个文件。省略 `-o` 时使用 `output` 作为文件名前缀。

指定 `-v` 时只生成该音色，输出到 `-o` 指定的路径，默认 `output.wav`。如任一目标文件已存在，请通过 `-o` 指定新路径。

已有官方 Pro 模型文件时，可将 `model.json`、`encoder.onnx` 和 `decoder.onnx` 放在同一目录后直接加载。

```sh
pnpm tts --model-dir ./models/pro "Hello from a local model." -o local.wav
```
