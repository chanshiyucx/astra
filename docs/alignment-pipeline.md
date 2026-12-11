# 精准跟读：音频-文本对齐预处理方案

目标：给定一段英文音频（mp3）和它的完整文本，产出**句子级 + 单词级**的时间轴，供网页在播放时同时高亮当前句子和当前单词，精度尽量做到几十毫秒以内。

实现在 `pipeline/align/`，已在 `sources/001` 上跑通（21.6 分钟音频，2187 个显示词，全流程约 75 秒）。

## 1. 方案选择

我们已经有准确的原文，所以问题是**强制对齐（forced alignment）**，不是语音识别。

| 工具 | 单词边界精度 | 长音频 | 在本流程中的角色 |
| --- | --- | --- | --- |
| Whisper large-v3（mlx-whisper） | 差：实测普遍**提前 0.2–1.3s** | 好 | 只用来**比对原文与实际读音的差异** |
| CTC 强制对齐（torchaudio MMS_FA 声学模型 + 自写 Viterbi） | 中：起点通常略晚 20–100ms | 好（全文一次对齐，音乐落到 blank） | **粗定位**：决定在哪里切句段 |
| Montreal Forced Aligner（MFA，`english_us_arpa`） | **好：音素级，起点与能量上升沿误差在 10ms 级** | 需要切成短句段 | **精对齐**：最终的单词时间 |
| aeneas 等 TTS+DTW | 只到句子级 | — | 不用 |

精度依据（在 001 上用短时能量包络抽查）：例如 33–41s 的实际发声起点在 34.3 / 35.8 / 37.2 / 38.6 / 40.0s，MFA 给出 34.365 / 35.835 / 37.195 / 38.595 / 40.055s；Whisper 给出的是 33.46 / 34.98 / 36.42 / 37.3 / 38.72s。

> 最初版本用 Whisper 时间切句段，结果有两类错误：句间停顿短时切点会落进单词；片头音乐会被混进句段，MFA 把 "this is daily english" 塞进了音乐里。改用 CTC 定位后这两个问题都消失了。

## 2. 流程总览

```
transcript.txt ─► [1 normalize] ─► tokens.json   显示词 / 朗读词 / 句子 / 段落
                                       │
audio.mp3 ─────► [2 asr]  mlx-whisper ─► asr.json      （缓存，只用于比对）
          ─────► [3 ctc]  MMS_FA + Viterbi ─► ctc.json （全文粗时间）
                                       │
                 [4 segment] 在真实停顿处切句段，长间隙（音乐）排除在外
                             原文 vs Whisper 比对 ─► diff.md（人工复核）
                                       │
                 [5 mfa] 每个句段 16k wav + .lab ─► mfa align ─► fine.json（音素级）
                                       │
                 [6 build] 回映射到显示词，质检 ─► alignment.json（网页用）+ qa.md
```

所有中间结果在 `pipeline/output/<id>/`，可以从任意一步重跑。

## 3. 各步骤细节

### 3.1 文本规范化（`align/normalize.py`）

原文同时承担“显示”和“对齐”两个角色，所以拆成两层：

- **显示词（token）**：原文中的一个词，`text` 不含两侧引号/括号/标点，带它在句子文本内的 `charStart/charEnd`。网页高亮的就是它。
- **朗读词（spoken）**：实际读出来的词，小写、无标点，交给对齐器。每个朗读词指向一个显示词（多对一）。

| 原文 | 朗读词 | 说明 |
| --- | --- | --- |
| `[start of story]` | —（不朗读） | 方括号段落只用于显示 |
| `“born” (born)` | `b o r n` | 括号内容与前一个词相同 = 逐字母拼读（经 Whisper 确认） |
| `(bachelor’s)` | `b a c h e l o r apostrophe s` | 拼读时撇号读作 apostrophe（经 Whisper 确认） |
| `(again!)` | `again` | 普通括号，正常朗读 |
| `1991` / `2017` | `nineteen ninety one` / `twenty seventeen` | 四位数按年份读 |
| `13` / `11th` | `thirteen` / `eleventh` | 基数词 / 序数词 |
| `Ph.D.` `U.S.` `ESLPod.com` | `p h d` `u s` `e s l pod dot com` | 字母缩写 |
| `Dr.` `St.` | `doctor` `saint` | 头衔，且不在此处断句 |
| `north-central` | `north central` | 连字符拆开 |

句子切分：以 `. ! ?`（可带后引号/括号）结尾，且下一个词不是小写开头；`Dr.` `St.` 永不断句。

同一套规范化也作用于 Whisper 输出，保证两边可比。

### 3.2 读音偏差：`sources/<id>/overrides.json`

规则覆盖不了的、或**录音与原文本身不一致**的地方，写在每个素材自己的 overrides 里。显示文本保持原文不变，只改对齐用的朗读词：

```json
{
  "words":  { "<书面词>": "<朗读词>", "(<词>)": "<拼读词的朗读>" },
  "tokens": [{ "sentence": 146, "text": "2017", "nth": 1, "spoken": "twenty sixteen", "note": "audio: Copyright 2016" }],
  "pronunciations": { "tse": ["T S EY1", "S EY1"] }
}
```

- `words`：全局替换（所有出现处）。
- `tokens`：只改某一句里第 `nth` 个该词；匹配不到会打印警告。
- `pronunciations`：给 MFA 词典补充或覆盖发音（ARPAbet）。词典里没有的词会自动用 G2P 生成，一般不需要手写。

001 中经“全文识别 + 片段二次识别”双重确认的 5 处读音偏差：标题读作 “Daily English **number** one”，“you **were** a native”，“inside of **a** city”，“podcast **is** written”，“Copyright **2016**”。

### 3.3 Whisper 识别（`align/asr.py`）

- `mlx-community/whisper-large-v3-mlx`，开启词级时间戳，约 1 分钟。
- **prompt 只放专有名词**（人名、站点名）。不要把原文放进 prompt：Whisper 会把 prompt 中的内容当作“已经说过”，直接跳过对应语音（初版因此漏识别了开头 17 秒）。
- 结果只用于比对，不参与计时。

### 3.4 CTC 粗对齐（`align/ctc.py`）

- 用 torchaudio 的 `MMS_FA` 声学模型在 MPS 上逐 30s（两侧各加 2s 上下文）计算全文 emission，缓存为 `emission.npy`。
- conda-forge 版 torchaudio 没有编译 `forced_align` 扩展，所以用 numpy 实现了标准 CTC Viterbi（`viterbi()`），全文 65k 帧 × 2 万状态约 10 秒。
- 输出每个朗读词的粗时间和平均后验分数。

### 3.5 切句段与比对（`align/segment.py`）

对相邻两句（前句末词 A、后句首词 B，用 CTC 时间）：

1. `B.start − A.end ≥ 1.5s`：视为非语音间隙（音乐、片头片尾），左句段在 A 之后 0.15–0.5s 的最安静处结束，右句段在 B 之前 0.5–0.15s 的最安静处开始，中间不进入任何句段。
2. 否则在 `[A.end, B.start]` 内找最安静的 10ms 帧；只有当间隙 ≥ 150ms 或该帧能量 ≤ −40 dBFS（确实是停顿）时才切，否则两句合并到同一句段。

同时把原文朗读词与 Whisper 词序列做比对（`difflib.SequenceMatcher`），不一致的地方写入 `diff.md`。

### 3.6 MFA 精对齐（`align/mfa.py`）

- 每个句段导出 16kHz 单声道 wav + `.lab`，`mfa align --single_speaker`，`beam 100 / retry_beam 400`，OOV 词用 `english_us_arpa` G2P 自动生成发音。
- MFA 需要调用同环境里的 kaldi/openfst 可执行文件，脚本会把 `.env/bin` 加入 PATH。
- 输出单词和音素区间，加上句段起点换算成全局时间。MFA 失败的句段回退到 CTC 时间并标记。

### 3.7 合并与质检（`align/build.py`）

- 显示词时间 = 其所有朗读词的 `[min start, max end]`；句子时间 = 首个有时间的词到末个有时间的词。
- 质检标记（写入词对象的 `flags` 和 `qa.md`）：

| 标记 | 含义 | 001 中的数量 |
| --- | --- | --- |
| `diff` | 该处原文与 Whisper 不一致 | 6（Whisper 自身错误，如 onto/on to、漏词） |
| `drift` | MFA 与 CTC 起点相差 > 250ms（不含拼读词与数字缩写） | 9（抽查均为 CTC 偏晚，MFA 正确） |
| `fallback` / `interpolated` | 未用上 MFA 时间 | 0 |
| `short` / `long` | 时长 < 40ms / > 1.5s | 2 / 1（`beautiful` 被拖长读，3.9s） |

001 最终结果：2328 个朗读词全部由 MFA 对齐，0 个失败句段；2187 个显示词中被标记 17 个。

## 4. 输出格式

`pipeline/output/<id>/alignment.json`（同目录有同一份 `audio.mp3`），时间统一为**毫秒整数**：

```json
{
  "id": "001",
  "audio": "audio.mp3",
  "duration": 1294785,
  "paragraphs": [{ "id": 0, "marker": false, "sentenceIds": [0, 1] }],
  "sentences": [
    {
      "id": 0,
      "paragraphId": 0,
      "start": 1090,
      "end": 7490,
      "text": "Welcome to Daily English 1 – Introducing Yourself.",
      "words": [
        { "text": "Welcome", "charStart": 0, "charEnd": 7, "start": 1090, "end": 1940 },
        { "text": "1", "charStart": 25, "charEnd": 26, "start": 3780, "end": 4600 }
      ]
    }
  ]
}
```

- `charStart/charEnd` 是在**该句 `text`** 内的偏移；按区间切片渲染即可保留原文的标点和空格。
- `marker: true` 的段落（如 `[start of story]`）里的词 `start/end` 为 `null`。
- 拼读词带 `"spell": true`（如 `(born)`，读的是 b-o-r-n）；有质检标记的词带 `flags`，前端可忽略。
- 词与词之间可能有停顿（`end` < 下一个词的 `start`），由前端决定高亮策略，推荐“保持到下一个词开始”。

## 5. 前端配合要点

- 不要用 `timeupdate` 驱动高亮（约 4Hz，滞后明显）；在 `requestAnimationFrame` 里读 `audio.currentTime`，用二分查找找到“最后一个 `start ≤ t` 的词”。`pipeline/review/index.html` 就是一个可直接参考的实现。
- **音频的服务端必须支持 HTTP Range 请求**，否则浏览器无法跳转（Python 自带的 `http.server` 就不支持，这也是 `review/serve.py` 存在的原因）。
- **对齐用的音频与网页播放的音频必须是同一个文件**。如需转码，先转码再跑流水线，否则编码器延迟会造成几十毫秒的固定偏移。
- 预留一个全局 `offsetMs` 微调项（复核页上有），用人工核对的几个词校准。

## 6. 使用方式

环境（一次性，约 2GB）：

```bash
brew install micromamba
cd pipeline && micromamba create -y -p ./.env -f environment.yml
export MFA_ROOT_DIR=$PWD/.mfa
for t in acoustic dictionary g2p; do ./.env/bin/mfa model download $t english_us_arpa; done
```

Whisper 与 MMS_FA 的模型首次运行时会自动下载到 HuggingFace / torch 的缓存目录。

处理一个素材：

```bash
cd pipeline && ./.env/bin/python -m align run 001
```

修改 `overrides.json` 或规范化规则后，从 normalize 开始重跑（Whisper 和 CTC emission 有缓存，约 1 分钟）：

```bash
cd pipeline && ./.env/bin/python -m align run 001 --from normalize
```

复核：

```bash
python3 pipeline/review/serve.py
```

然后打开 `http://127.0.0.1:8765/review/?id=001`：点任意词跳转播放，波浪下划线标出有质检标记的词，可调速度和偏移。

发布（生成上传到 R2 的目录 `pipeline/dist/`，见 [web.md](web.md)）：

```bash
cd pipeline && ./.env/bin/python -m align publish
```

## 7. 新增素材

1. 新建 `pipeline/sources/<id>/`，放入 `audio.mp3` 和 `transcript.txt`。
2. 运行 `python -m align run <id>`。
3. 看 `output/<id>/diff.md`：
   - 规范化没覆盖的写法：补到 `align/normalize.py`（通用）或该素材的 `overrides.json` → `words`。
   - 录音与原文不符：确认后写到 `overrides.json` → `tokens`。可以截取该处前后几秒单独再识别一次，如果仍然一致就是真实偏差；如果不一致，说明是长音频识别的伪影，忽略即可。
4. 重跑，直到 `diff.md` 只剩 Whisper 自身的识别错误；再用复核页抽查 `qa.md` 中列出的词。
5. 可选：在 `sources/<id>/meta.json` 写课程标题 `{"title": "..."}`，没有时用第一句。
6. 运行 `python -m align publish`，把 `dist/` 同步到 R2。
