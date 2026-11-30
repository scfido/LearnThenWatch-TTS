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
