# 精准跟读：音频-文本对齐预处理方案

目标：给定一段英文音频（mp3）和它的完整文本，产出**句子级 + 单词级**的时间轴，供网页在播放时同时高亮当前句子和当前单词，精度尽量做到几十毫秒以内。

实现在 `pipeline/align/`，已在 `library/lessons/0001-Introducing Yourself` 上跑通（21.6 分钟音频，2187 个显示词；首次约 2.5 分钟，之后复用 Whisper 结果约 1.5 分钟）。

整个流程是纯脚本的：只需提供 `audio.mp3` 和 `transcript.txt`，原文与录音不一致的地方由脚本自动核对和修正，不需要人工或 AI 复核。

## 1. 方案选择

我们已经有准确的原文，所以问题是**强制对齐（forced alignment）**，不是语音识别。

| 工具 | 单词边界精度 | 长音频 | 在本流程中的角色 |
| --- | --- | --- | --- |
| Whisper large-v3（mlx-whisper） | 差：实测普遍**提前 0.2–1.3s** | 好 | 只用来**找出并核对原文与实际读音的差异**，不参与计时 |
| CTC 强制对齐（torchaudio MMS_FA 声学模型 + 自写 Viterbi） | 中：起点通常略晚 20–100ms | 好（全文一次对齐，音乐落到 blank） | **粗定位**：决定在哪里切句段 |
| Montreal Forced Aligner（MFA，`english_us_arpa`） | **好：音素级，起点与能量上升沿误差在 10ms 级** | 需要切成短句段 | **精对齐**：最终的单词时间 |
| aeneas 等 TTS+DTW | 只到句子级 | — | 不用 |

精度依据（在第 1 课上用短时能量包络抽查）：例如 33–41s 的实际发声起点在 34.3 / 35.8 / 37.2 / 38.6 / 40.0s，MFA 给出 34.365 / 35.835 / 37.195 / 38.595 / 40.055s；Whisper 给出的是 33.46 / 34.98 / 36.42 / 37.3 / 38.72s。

> 最初版本用 Whisper 时间切句段，结果有两类错误：句间停顿短时切点会落进单词；片头音乐会被混进句段，MFA 把 "this is daily english" 塞进了音乐里。改用 CTC 定位后这两个问题都消失了。

## 2. 流程总览

```
transcript.txt ─► [1 normalize] ─► normalized.json   显示词 / 朗读词 / 句子 / 段落
                                       │
audio.mp3 ─────► [2 asr]  mlx-whisper ─► asr.json    （缓存，音频不变就不重跑）
                                       │
                 [3 verify] 原文 vs Whisper 的每处差异截段重听，按录音修正朗读词 ─► tokens.json
                                       │
          ─────► [4 ctc]  MMS_FA + Viterbi ─► ctc.json （全文粗时间）
                                       │
                 [5 segment] 在真实停顿处切句段，长间隙（音乐）排除在外
                                       │
                 [6 mfa] 每个句段 16k wav + .lab ─► mfa align ─► fine.json
                                       │
                 [7 build] 回映射到显示词 ─► alignment.json（网页用）+ report.md
```

### 目录结构

```
pipeline/
  align/  environment.yml              代码（git）
  library/                             需要长期保留的文件，= R2 根目录，整个目录同步上去
    catalog.json                       课程列表（python -m align catalog 生成）
    lessons/<dir>/
      audio.mp3                        源音频，全流程唯一一份（你提供）
      transcript.txt                   原文（你提供）
      alignment.json                   最终产物，网页读取
  work/<dir>/                          本地缓存与报告，不上传，可随时删除
    audio16k.wav  emission.npy  asr.json    解码、声学模型、Whisper 的缓存（音频改了自动失效）
    normalized.json  verify.json  tokens.json  ctc.json  segments.json  fine.json   各阶段中间结果
    mfa/                               MFA 工作目录
    report.md                          对齐报告
```

划分原则：网页需要的、或丢了无法自动重新生成的放 `library/`，其余放 `work/`。`library/` 和 `work/` 都不进 git，`library/` 以 R2 为备份。

### 课程目录命名

格式为 `<4 位编号>-<标题>`，标题原样书写，大小写和标点都保留：

```
0001-Introducing Yourself
0016-Attending an Ex’s Wedding
```

`python -m align catalog` 由目录名生成三项：

| 字段 | 例子 | 用途 |
|---|---|---|
| `dir` | `0016-Attending an Ex’s Wedding` | 目录名，也是 R2 上的路径 |
| `title` | `Attending an Ex’s Wedding` | 去掉编号，网页上原样显示 |
| `id` | `0016-attending-an-exs-wedding` | 网页地址用的 slug：转小写，去掉撇号，带重音的字母换成不带的（é → e），其余符号连续的一段换成一个 `-` |

- 不同目录生成了相同的 slug 时（例如 `0001-Introducing Yourself` 和 `0001-Introducing-Yourself`），`catalog` 报错，不写文件。
- 不要用 `/` 和 `:`。`? * " < > |` 在 Windows 上不能用作文件名，如果可能在 Windows 上操作，也要避开。
- 名字里有空格，命令行里要加引号：`./build.sh "0016-Attending an Ex’s Wedding"`。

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
| `1991` / `2017` | `nineteen ninety one` / `twenty seventeen` | 独立四位整数按年份读，百分比按数量读 |
| `13` / `11th` / `1,000,000` | `thirteen` / `eleventh` / `one million` | 基数词 / 序数词 |
| `$20` / `$1.50` | `twenty dollars` / `one dollar and fifty cents` | 金额；`$20 bills` 这类读单数 dollar 的写法不单独处理 |
| `5%` / `2.5%` | `five percent` / `two point five percent` | 百分比、小数 |
| `1990s` / `’90s` | `nineteen nineties` / `nineties` | 年代 |
| `7:30` / `7:05` / `5:00` | `seven thirty` / `seven oh five` / `five o'clock` | 时刻；整点后面紧跟 a.m. / p.m. 时不读 o'clock（`7:00 AM` → `seven a m`） |
| `a.m.` `p.m.` `AM` `PM` | `a m` `p m` | 按字母读；小写不带点的 `am` 是动词，不在此列 |
| `Ph.D.` `U.S.` `ESLPod.com` | `p h d` `u s` `e s l pod dot com` | 字母缩写 |
| `Dr.` `St.` | `doctor` `saint` | 头衔，且不在此处断句 |
| `north-central` | `north central` | 连字符拆开 |

句子切分：以 `. ! ?`（可带后引号/括号）结尾，且下一个词不是小写开头；`Dr.` `St.` 永不断句。

同一套规范化也作用于 Whisper 输出，保证两边可比。Whisper 有时把一个词拆成两条：时刻拆成 `7` + `.30.`，o'clock 拆成 `o` + `'clock`，比对前先合回来，各自保留时间戳；百分比拆成 `5` + `%`，单独的 `%` 读作 percent。所有课程通用的写法（缩写、头衔等）加在 `ABBREVIATIONS` 里。

### 3.2 Whisper 识别（`align/asr.py`）

- `mlx-community/whisper-large-v3-mlx`，开启词级时间戳，约 1 分钟。结果缓存为 `asr.json`，音频不变就一直复用。
- **prompt 只放专有名词**（人名、站点名）。不要把原文放进 prompt：Whisper 会把 prompt 中的内容当作“已经说过”，直接跳过对应语音（初版因此漏识别了开头 17 秒）。
- 结果只用于找差异，不参与计时。

### 3.3 核对差异（`align/verify.py`）

原文和录音并不总是一致：主持人会临场改词，原文的年份也可能没更新。对齐时如果坚持用原文，这几处的高亮会错位。

把原文朗读词与 Whisper 词序列做比对（`difflib.SequenceMatcher`，相隔不到 2 个词的差异合并为一处），然后对每一处差异，按 Whisper 的时间截取该处前后各 4 个词再加 1 秒的音频，**单独再识别一次**，看截段里原文前后两个词之间是什么：

| 截段重听的结果 | 结论 | 处理 |
| --- | --- | --- |
| 与原文一致 | 整段识别听错了（长音频识别常见） | 保持原文 |
| 与整段识别一致（两次独立识别都和原文不同） | 录音确实与原文不同 | 按录音修正这几个词的**朗读词**，显示文本不变 |
| 都不一致，或差异超过 6 个词 | 无法判断 | 保持原文，在报告里列为问题 |
| 差异在全文开头之前或结尾之后 | 原文之外的语音（片头、广告） | 不参与对齐 |

修正时多出来的词归到后面的显示词（例如录音读作 “Daily English **number** one”，原文是 `1`，于是 `1` 的朗读词变成 `number one`）；替换的词按顺序分摊到原来的显示词上。

第 1 课有 15 处差异：5 处判定为录音与原文不同（“Daily English **number** one”，“you **were** a native”，“inside of **a** city”，“podcast **is** written”，“Copyright **2016**”），10 处判定为整段识别听错。这和之前人工逐条核对的结论完全一致。

### 3.4 CTC 粗对齐（`align/ctc.py`）

- 对齐的是 verify 修正后的朗读词。
- 用 torchaudio 的 `MMS_FA` 声学模型在 MPS 上逐 30s（两侧各加 2s 上下文）计算全文 emission，缓存为 `emission.npy`。
- conda-forge 版 torchaudio 没有编译 `forced_align` 扩展，所以用 numpy 实现了标准 CTC Viterbi（`viterbi()`），全文 65k 帧 × 2 万状态约 10 秒。
- 输出每个朗读词的粗时间和平均后验分数。

### 3.5 切句段（`align/segment.py`）

对相邻两句（前句末词 A、后句首词 B，用 CTC 时间）：

1. `B.start − A.end ≥ 1.5s`：视为非语音间隙（音乐、片头片尾），左句段在 A 之后 0.15–0.5s 的最安静处结束，右句段在 B 之前 0.5–0.15s 的最安静处开始，中间不进入任何句段。
2. 否则在 `[A.end, B.start]` 内找最安静的 10ms 帧；只有当间隙 ≥ 150ms 或该帧能量 ≤ −40 dBFS（确实是停顿）时才切，否则两句合并到同一句段。


### 3.6 MFA 精对齐（`align/mfa.py`）

- 每个句段导出 16kHz 单声道 wav + `.lab`，`mfa align --single_speaker`，`beam 100 / retry_beam 400`，OOV 词用 `english_us_arpa` G2P 自动生成发音。
- 词典里没有或读错的词写在 `mfa.py` 的 `LEXICON` 里（ARPAbet），对所有课程生效，例如主持人的姓 `tse`。
- MFA 需要调用同环境里的 kaldi/openfst 可执行文件，脚本会把 `.env/bin` 加入 PATH。
- 输出单词区间，加上句段起点换算成全局时间。

### 3.7 合并与报告（`align/build.py`）

- 每个朗读词的时间：MFA，没有则用 CTC（该句段 MFA 失败），再没有则按前后插值。
- 显示词时间 = 其所有朗读词的 `[min start, max end]`；句子时间 = 首个有时间的词到末个有时间的词。
- `work/<dir>/report.md` 列出 verify 对每处差异的结论，以及时间可疑的词：

| 标记 | 含义 | 算问题 | 第 1 课 |
| --- | --- | --- | --- |
| `ctc` / `interpolated` | 没用上 MFA 时间 | 是 | 0 |
| `short` / `long` | 时长 < 40ms / > 1.5s（不含拼读词） | 否，仅供参考 | 2 / 1（`beautiful` 被拖长读，3.9s） |

**问题** = MFA 失败的句段 + 无法判断的差异 + 没用上 MFA 时间的词。有问题时 `run` 以退出码 1 结束，并提示查看报告；`alignment.json` 照常生成。第 1 课：2328 个朗读词全部由 MFA 对齐，没有问题。

## 4. 输出格式

`library/lessons/<dir>/alignment.json`（同目录的 `audio.mp3` 就是对齐时用的音频），时间统一为**毫秒整数**：

```json
{
  "schema": 1,
  "id": "0001-Introducing Yourself",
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
- 拼读词带 `"spell": true`（如 `(born)`，读的是 b-o-r-n）。
- 词与词之间可能有停顿（`end` < 下一个词的 `start`），由前端决定高亮策略，推荐“保持到下一个词开始”。

## 5. 前端配合要点

- 不要用 `timeupdate` 驱动高亮（约 4Hz，滞后明显）；在 `requestAnimationFrame` 里读 `audio.currentTime`，用二分查找找到“最后一个 `start ≤ t` 的词”。实现见 `web/components/reader/`。
- **音频的服务端必须支持 HTTP Range 请求**，否则浏览器无法跳转（Python 自带的 `http.server` 就不支持；R2 和 `pnpm dev:local` 的本地服务器都支持）。
- **对齐用的音频与网页播放的音频必须是同一个文件**。如需转码，先转码再跑流水线，否则编码器延迟会造成几十毫秒的固定偏移。

## 6. 使用方式

环境（一次性，约 2GB）：

```bash
brew install micromamba
cd pipeline && micromamba create -y -p ./.env -f environment.yml
export MFA_ROOT_DIR=$PWD/.mfa
for t in acoustic dictionary g2p; do ./.env/bin/mfa model download $t english_us_arpa; done
```

Whisper 与 MMS_FA 的模型首次运行时会自动下载到 HuggingFace / torch 的缓存目录。

conda 环境里的可执行文件写死了绝对路径，**移动或重命名项目目录后环境会失效**（例如 `mfa` 找不到解释器、内置 `sqlite3` 崩溃）。这时删掉 `.env` 用上面的命令重建即可，包大多在本地缓存里，不到一分钟；同时把 `.mfa/global_config.yaml` 里的 `temporary_directory` 改成新路径。

对齐（在仓库根目录运行，`build.sh` 调用 `python -m align run`，然后更新 `catalog.json`）：

```bash
./build.sh                                  # 所有新增或改过的课程
./build.sh "0001-Introducing Yourself"      # 指定课程（可以写多个），总是重跑
./build.sh -j 4                             # MFA 并行数，默认 8
```

不带参数时，处理 `alignment.json` 不存在、或比 `audio.mp3` / `transcript.txt` 旧的课程；都是最新的就什么也不做。每课都会从头跑完 7 步，Whisper 结果、音频解码和 CTC emission 有缓存，音频不变就复用（约 1.5 分钟）。想完全从头来，删掉 `work/<dir>/` 即可。

结束时每课打印 `no problems` 或问题数；任意一课有问题，退出码为 1（`catalog.json` 照常更新）。

课程列表由 `build.sh` 和 `sync_r2.sh` 自动生成，也可以单独运行：`cd pipeline && ./.env/bin/python -m align catalog`。它先检查所有目录的 slug 有没有重复，然后检查每一课：缺文件，或 `alignment.json` 里的 `id` 与目录名不符（改了目录名要重跑），时跳过（SKIP）；音频或原文比 `alignment.json` 新（改了没重跑），或音频是 VBR 编码（浏览器跳转不准）时警告（WARN）。然后写 `library/catalog.json`。

同步到 R2（桶 `astra`，rclone 远端 `cf-r2`，域名 `assets.astra.shiyu.me`）：

```bash
./sync_r2.sh --dry-run    # 先看会上传、删除哪些文件
./sync_r2.sh              # 推送：先运行 catalog，再把 library/ 完整镜像到 R2
./sync_r2.sh pull         # 拉取：新机器从 R2 恢复 library/，不删除本地文件
```

- 推送是镜像：本地删掉或改名的文件，远端也会删除。`user/` 除外，那里是网页写入的收藏（见 web.md），推送和拉取都不碰它。`catalog.json` 里没有课程时脚本拒绝推送，避免空目录覆盖掉桶里的内容。脚本将比对结果与本地、远端文件清单逐项核对，清单不一致就中止。涉及删除时先列出全部路径并要求确认。上传成功后只删除确认过的路径。如果发现待删文件已在本地恢复，会取消整批删除，请重新同步。
- 用大小和 MD5 判断文件是否变化（`--checksum`），只重新生成了 `alignment.json`、内容没变时不会重新上传。
- 被替换或删除的文件会清除 CDN 缓存（Cloudflare 默认在边缘缓存 `.mp3`）。需要设置 `CLOUDFLARE_ZONE_ID` 和 `CLOUDFLARE_API_TOKEN`（权限 Zone → Cache Purge），没设置时脚本会列出需要手动清除的 URL。
- 上传或删除中途失败时，脚本仍会尝试清理本次可能受影响的 URL，并返回失败。清理未成功或未配置凭据时，路径保存在本机 `pipeline/work/r2-purge.txt`，下次推送会一并重试。清理成功后自动移除清单。手动清理全部 URL 后也可删除该文件。

## 7. 新增素材

1. 新建 `pipeline/library/lessons/<dir>/`（按上面的命名规则，如 `0002-Talking About Your Family`），放入 `audio.mp3`（CBR）和 `transcript.txt`。可以一次放多课。
2. `./build.sh`。
3. 想先看效果：`cd web && pnpm dev:local`，网页直接读本地的 `library/`。
4. `./sync_r2.sh`（会先运行 `catalog`）。

`build.sh` 报告有问题时才需要看 `work/<dir>/report.md`：

- **无法判断的差异**：多半是原文与录音有整句以上的出入（漏了一段、多了一段、放错了原文），改 `transcript.txt` 后重跑。
- **MFA 失败的句段**：通常也是原文与录音对不上，或是规范化没覆盖的写法（例如新的缩写），补到 `normalize.py` 的 `ABBREVIATIONS` 后重跑。
- 某个词的发音词典里没有、G2P 又猜错：补到 `mfa.py` 的 `LEXICON`。
