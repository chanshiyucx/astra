import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
import soundfile as sf

from align import common, normalize, segment, verify


class AlignmentTimesTest(unittest.TestCase):
    def test_clock_times_in_whisper_text_use_spoken_words(self):
        self.assertEqual(
            verify.to_words(["until 7:30.", "at 07:05", "at 7:00"]),
            ["until", "seven", "thirty", "at", "seven", "oh", "five", "at", "seven", "o'clock"],
        )

    def test_whisper_can_split_a_clock_time_into_two_entries(self):
        self.assertEqual(verify.hyp_words({"words": [
            {"text": "7", "start": 1.0, "end": 1.3},
            {"text": ".30.", "start": 1.3, "end": 1.9},
        ]}), [
            {"w": "seven", "start": 1.0, "end": 1.3},
            {"w": "thirty", "start": 1.3, "end": 1.9},
        ])

    def test_money_percentages_and_decades_use_spoken_words(self):
        for written, spoken in {
            "$1": "one dollar",
            "$15.00": "fifteen dollars",
            "$1,250.50": "one thousand two hundred fifty dollars and fifty cents",
            "$0.99": "ninety nine cents",
            "$10-$20": "ten dollars twenty dollars",
            "5%": "five percent",
            "2.5%": "two point five percent",
            "1,250%": "one thousand two hundred fifty percent",
            "1990%": "one thousand nine hundred ninety percent",
            "2017.05%": "two thousand seventeen point zero five percent",
            "1990s": "nineteen nineties",
            "’90s": "nineties",
            "1900s": "nineteen hundreds",
            "2000s": "two thousands",
            "1,000,000": "one million",
            "2,500,000,000": "two billion five hundred million",
            "2017": "twenty seventeen",
            "21st": "twenty first",
        }.items():
            with self.subTest(written):
                self.assertEqual(normalize.spoken_words(written), spoken.split())

    def test_whisper_can_split_a_percentage_into_two_entries(self):
        words = verify.hyp_words({"words": [
            {"text": "1,250", "start": 0.0, "end": 1.0},
            {"text": "%.", "start": 1.0, "end": 1.3},
        ]})
        self.assertEqual([w["w"] for w in words], normalize.spoken_words("1,250%"))
        self.assertEqual(words[-1], {"w": "percent", "start": 1.0, "end": 1.3})
        self.assertEqual(verify.hyp_words({"words": [
            {"text": "5", "start": 1.0, "end": 1.3},
            {"text": "%", "start": 1.3, "end": 1.9},
        ]}), [
            {"w": "five", "start": 1.0, "end": 1.3},
            {"w": "percent", "start": 1.3, "end": 1.9},
        ])

    def test_am_and_pm_are_read_as_letters(self):
        self.assertEqual(
            verify.to_words(["6:45 a.m.", "9 p.m.", "7 AM", "I am"]),
            ["six", "forty", "five", "a", "m", "nine", "p", "m", "seven", "a", "m", "i", "am"],
        )

    def test_whole_hours_before_am_or_pm_have_no_oclock(self):
        self.assertEqual(verify.to_words(["7:00 AM,", "5:00 and 7:00 here"]), [
            "seven", "a", "m", "five", "o'clock", "and", "seven", "o'clock", "here",
        ])

    def test_transcript_tokens_drop_oclock_before_am(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.multiple(common, LESSONS_DIR=root / "lessons", WORK_DIR=root / "work"):
                paths = common.Paths("test-lesson")
                paths.lesson.mkdir(parents=True)
                paths.transcript.write_text("It's about 7:00 AM, and I'm up. We leave at 5:00.\n")
                spoken = {t["text"]: t["spoken"] for t in normalize.run(paths)["tokens"]}
                self.assertEqual(spoken["7:00"], ["seven"])
                self.assertEqual(spoken["AM"], ["a", "m"])
                self.assertEqual(spoken["5:00"], ["five", "o'clock"])

    def test_whisper_splits_oclock_into_two_entries(self):
        self.assertEqual(verify.hyp_words({"words": [
            {"text": "5", "start": 1.0, "end": 1.4},
            {"text": "o", "start": 1.4, "end": 1.6},
            {"text": "'clock.", "start": 1.6, "end": 2.0},
        ]}), [
            {"w": "five", "start": 1.0, "end": 1.4},
            {"w": "o'clock", "start": 1.4, "end": 2.0},
        ])

    def test_missing_boundary_times_keep_the_audio_for_mfa(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.multiple(common, LESSONS_DIR=root / "lessons", WORK_DIR=root / "work"):
                paths = common.Paths("test-lesson")
                paths.lesson.mkdir(parents=True)
                paths.audio.touch()
                sf.write(paths.wav16k, np.zeros(4 * common.SAMPLE_RATE), common.SAMPLE_RATE)
                common.write_json(paths.file("tokens.json"), {
                    "sentences": [{"id": 0, "tokenIds": [0, 1, 2]}, {"id": 1, "tokenIds": [3, 4]}],
                    "tokens": [{"spoken": [word]} for word in "before seven after eight later".split()],
                })
                common.write_json(paths.file("ctc.json"), {
                    "words": [None, {"start": 0.6, "end": 0.9}, None, {"start": 2.5, "end": 2.8}, None],
                })

                self.assertEqual(segment.run(paths)["segments"], [
                    {"id": 0, "start": 0.0, "end": 4.0, "sentenceIds": [0, 1], "spoken": [0, 5]},
                ])
