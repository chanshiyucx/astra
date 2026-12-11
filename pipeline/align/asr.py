"""Stage 2: coarse word timings from Whisper (MLX), used only for anchoring and diffing."""

from __future__ import annotations

from .common import Paths, write_json

MODEL = "mlx-community/whisper-large-v3-mlx"
PROMPT = "Jeff McQuillan, Lucy Tse, ESLPod.com, Ph.D."


def run(paths: Paths, *, model: str = MODEL) -> None:
    import mlx_whisper

    # Only proper nouns go in the prompt: transcript text in the prompt makes Whisper skip
    # that speech as "already said".
    prompt = PROMPT
    result = mlx_whisper.transcribe(
        str(paths.audio),
        path_or_hf_repo=model,
        language="en",
        word_timestamps=True,
        condition_on_previous_text=False,
        initial_prompt=prompt,
        verbose=False,
    )
    words = []
    for seg in result["segments"]:
        for w in seg.get("words", []):
            words.append({
                "text": w["word"].strip(),
                "start": round(float(w["start"]), 3),
                "end": round(float(w["end"]), 3),
                "p": round(float(w.get("probability", 0.0)), 3),
            })
    write_json(paths.file("asr.json"), {"model": model, "text": result["text"], "words": words})
    print(f"[asr] {len(words)} words")
