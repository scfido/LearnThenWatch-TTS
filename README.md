# 学后看 · TTS

- **教育 TTS 试听对照**。用相同文本比较 Qwen、Klein、Kokoro 和豆包 TTS 3.0 的英美发音。 [打开网页版试听对照表](https://scfido.github.io/LearnThenWatch-TTS/)
- **学后看·电视英语发音库**。从 KET 和 PET 课程表批量生成英美单词与例句音频，并发布到电视项目。

需要 Node.js 22.12 或更高版本。用 `pnpm tts --help` 查看入口。也可以将命令中的 `pnpm tts` 换为 `node src/cli.js`。云端合成只需 Node.js，Klein 和 Kokoro 本地合成另需安装模型 SDK。

## 教育 TTS 试听对照

```sh
pnpm tts test --model qwen-audio-3.1-tts-next
pnpm tts test --model qwen-audio-3.1-tts-flash
pnpm tts test --model klein-tts-x1.5-pro
pnpm tts test --model kokoro-82m-fp32
pnpm tts test --model doubao-seed-tts-3-0 --case 1-01
```

每个模型使用同一批 24 条文本，分别生成英式和美式 MP3，保存在 `test-audio/<模型 ID>/`。可用 `--group`、`--case` 或 `--accent` 试跑小批量，用 `--dry-run` 查看计划。重跑会跳过现有样本，指定 `--force` 可重新生成。试听页只展示已有音频的模型，生成豆包样本后运行 `node src/build-pages.js` 可在 `.cache/github-pages/` 预览。GitHub Pages 会在相应改动进入 `main` 后构建发布。

### 模型配置

云端首次合成会从 `.env.example` 创建本地 `.env`，也可以提前复制一份。环境变量优先于 `.env`。

- **Qwen**。填写同一地域的 `DASHSCOPE_API_KEY` 和 `SFM_WORKSPACE_ID`。默认使用华北 2（北京），新加坡业务空间使用 `SFM_REGION=ap-southeast-1`。Next 的音色描述和可选的公网 HTTPS 参考音频在 `.env` 配置，Flash 的英式、美式默认音色分别为 Emily_v3.1 和 Abby_v3.1。 [百炼音频生成 API](https://docs.modelstudio.console.alibabacloud.com/zh/model-studio/audio-generation-api)
- **Klein-TTS-X1.5-Pro**。运行 `pnpm install --frozen-lockfile`。默认在 `.cache/klein-tts/` 复用已有 ONNX 权重，首次使用时下载缺少的文件。可以用环境变量 `KLEIN_MODEL_DIR` 指定本地 ONNX 文件目录。英式使用 Isabella，美式使用 Sarah。输出 MP3 需要带 `libmp3lame` 的 FFmpeg，可用环境变量 `FFMPEG_BINARY` 指定可执行文件。 [Klein 模型卡](https://huggingface.co/klein-ml/Klein-TTS-X1.5-Pro)
- **Kokoro-82M v1.0**。运行 `pnpm install --frozen-lockfile` 后，在 Node.js 用 CPU 运行 FP32 ONNX 权重。首次使用时下载约 326 MB 的模型，加上 tokenizer 缓存在 `.cache/kokoro/`，之后可离线合成。英式默认使用 Emma（`bf_emma`），美式默认使用 Heart（`af_heart`）。MP3 和 Klein 共用 FFmpeg。 [Kokoro ONNX 模型](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX)
- **豆包 TTS 3.0**。在 `.env` 填写 `DOUBAO_API_KEY`。默认使用官方示例的 3.0 音色，可用 `DOUBAO_VOICE_EN_GB` 和 `DOUBAO_VOICE_EN_US` 改为账号有权限的音色。英式使用 `en-GB`，美式使用 `en`。可用 `pnpm test` 运行流式响应的模拟测试。 [豆包 HTTP 流式接口](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-http-streaming?lang=zh)

在线生成时，单条命令和批量进度会显示本次累计请求数和合成成功数。请求数包含重试，缓存命中不计入在线用量。豆包按官方规则估算成功合成的计费字符数。百炼显示接口返回的 Token、字符数和音频时长，缺少 Token 时会标明并显示对应的提交文本字符数。实际扣费以各平台账单为准。 [豆包字符规则](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-intro?lang=zh) · [百炼音频生成 API](https://docs.modelstudio.console.alibabacloud.com/zh/model-studio/audio-generation-api) · [百炼语音合成 API](https://docs.modelstudio.console.alibabacloud.com/zh/model-studio/qwen-audio-tts-http-api)

### 单条试听

```sh
pnpm tts synth --accent en-gb "Please record your answer." -o british.mp3
pnpm tts synth --model klein-tts-x1.5-pro -i script.txt -o script.wav
pnpm tts synth --model kokoro-82m-fp32 --accent en-gb "Please record your answer." -o kokoro.wav
pnpm tts synth --model doubao-seed-tts-3-0 --accent en-us "Please record your answer." -o doubao.mp3
```

输入文件使用 UTF-8，`-i -` 从标准输入读取。省略模型时使用 `QWEN_MODEL`，省略输出路径时写入 `output.mp3`。Qwen Next、Klein 和 Kokoro 可通过 `.wav` 后缀输出 WAV。原有的 `pnpm tts "文本"`、`pnpm tts:test`、`pnpm course:audio` 和豆包快捷命令 `pnpm tts:doubao` 都使用同一套实现。

## 电视英语发音库

```sh
pnpm tts course --dry-run
pnpm tts course --batch ket-words --limit 4
pnpm tts course --batch ket-words
pnpm tts course --batch ket-sentences
pnpm tts course --batch pet-words
pnpm tts course --batch pet-sentences
pnpm tts course --publish-only
```

默认从同级 `LearnThenWatch` 读取课程表，可用 `--project` 指定目录。用 `--dry-run` 查看四批数量，用 `--limit` 先生成少量样本。课程继续使用 Qwen Next 生成英美词句，英式词条和部分美式词条附带 IPA 提示。课程单词和句子的默认 MP3 恒定码率分别为 48 和 64 kbps。

音频先保存在 `.cache/course-audio`。同一课程和合成配置下，试听、重跑和跨批次共用音频会复用缓存。四批完成后，`--publish-only` 将成品写入电视项目的 `app/src/main/assets/audio`，同时更新索引和课程表。

同一进程默认每隔至少 500 毫秒发起一次百炼合成请求。HTTP 429 请求频率限制触发退避，最多重试 5 次。可在 `.env` 中调整 `QWEN_REQUEST_INTERVAL_MS`。


### 用豆包生成整套课程

```sh
pnpm tts course --model doubao-seed-tts-3-0 --all
```

命令读取 `.env` 中的豆包 API Key 和英美音色，按课程索引生成两种口音的单词和例句。豆包使用原文及英美语言代码，输出 24 kHz、64 kbps MP3。课程表中的 `Meaning:` 释义占位沿用课程现有规则，仅生成对应的词音频。

结果位于 `.cache/course-audio/doubao-seed-tts-3-0/` 下按课程内容和音色配置区分的目录。完成后会一并生成 `audio/pronunciations.json`、`curriculum.tsv` 和 `licenses/coverage.json`，并打印完整路径。中断后可用同一命令续跑。只有显式运行 `pnpm tts course --model doubao-seed-tts-3-0 --publish-only` 才会更新电视项目资产。
