# 学后看 · 课程语音生成

通过阿里云百炼的 `qwen-audio-3.1-tts-next` 在线生成英语学习音频。需要 Node.js 22.12 或更高版本。可以用 pnpm 运行命令，也可以直接用 Node.js，无需安装项目依赖。[百炼音频生成 API](https://docs.modelstudio.console.alibabacloud.com/zh/model-studio/audio-generation-api)

## 配置百炼

首次合成时，程序会从 `.env.example` 生成项目根目录的 `.env`。填入同一地域的 `DASHSCOPE_API_KEY` 和 `SFM_WORKSPACE_ID`。默认使用华北 2（北京）。如果业务空间在新加坡，将 `SFM_REGION` 改为 `ap-southeast-1`。

`.env.example` 列出了默认、英式和美式音色的描述示例。`QWEN_VOICE_*` 控制朗读提示词，可用对应的 `QWEN_REFERENCE_AUDIO_*` 提供参考音频。模型、语速、随机种子、采样率和声道也在 `.env` 配置。`QWEN_LANGUAGE_HINTS` 默认是 `en`，请求会发送 `language_hints: ["en"]`。

## 生成试听音频

```sh
node src/cli.js --accent en-gb "Please record your answer." -o british.mp3
node src/cli.js --accent en-us "Please record your answer." -o american.mp3
node src/cli.js -i script.txt -s 0.9 -o script.mp3
```

也可以用 `pnpm tts` 运行上述命令。默认输出 `output.mp3`，指定 `.wav` 后缀可输出 WAV。输入文件使用 UTF-8，`-i -` 从标准输入读取。省略 `--accent` 时使用默认音色。

## 统一语音测试

[打开网页版试听对照表](https://scfido.github.io/LearnThenWatch-TTS/)

## 生成电视英语课程 MP3

直接下载千问生成的 MP3。课程单词和句子分别默认使用 48 和 64 kbps 恒定码率，可在 `.env` 配置。

```sh
node src/course-audio.js --dry-run
node src/course-audio.js --batch ket-words --limit 4
```

用 `--dry-run` 查看四批数量。先用 `--limit` 试听，再去掉该参数生成整批。每次运行只处理 `--batch` 指定的一批。

```sh
node src/course-audio.js --batch ket-words
node src/course-audio.js --batch ket-sentences
node src/course-audio.js --batch pet-words
node src/course-audio.js --batch pet-sentences
node src/course-audio.js --publish-only
```

也可以用 `pnpm course:audio` 运行上述命令。默认读取同级 `LearnThenWatch` 项目的课程表，可用 `--project` 指定目录。每个词或自然例句分别请求英式和美式朗读。英式词条会提供课程表的 IPA，部分容易误读的美式词条会提供对应的美式 IPA。

下载时检查 MP3 文件头，并保存在 `.cache/course-audio`。同一课程和生成配置下，试听、重跑和跨批次共用的音频会复用缓存。四批完成后，`--publish-only` 将完整的音频写入电视项目的 `app/src/main/assets/audio` 并更新索引和课程表。

同一进程默认每隔至少 500 毫秒发起一次百炼合成请求。遇到 HTTP 429 请求频率限制时，批次会暂停发起新请求，并按退避间隔最多重试 5 次。若仍触发限流，可在 `.env` 中增大 `QWEN_REQUEST_INTERVAL_MS` 后重跑同一批次。建议一次只运行一个批次。
