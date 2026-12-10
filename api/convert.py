import json
import logging
import re
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

from music_toolkit.core import create_score, load_audio, save_score, transcribe_notes, transpose_notes

MAX_WAV_BYTES = 4_000_000
AUDIO_ERRORS = {
    "Audio must be mono": "모노 WAV 파일을 선택해 주세요. 스테레오 WAV는 사용할 수 없습니다.",
    "Audio must be at most 30 seconds": "길이가 30초 이하인 WAV 파일을 선택해 주세요.",
    "Audio must contain at least one frame": "파일에 오디오 샘플이 없습니다.",
}


class handler(BaseHTTPRequestHandler):
    def respond(self, status, body, content_type, **headers):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in headers.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def error(self, status, message):
        body = json.dumps({"error": message}, ensure_ascii=False).encode("utf-8")
        self.respond(status, body, "application/json; charset=utf-8")

    def do_POST(self):
        target = urlsplit(self.path)
        if target.path != "/api/convert":
            return self.error(404, "요청한 변환 경로가 없습니다.")

        shift = parse_qs(target.query).get("semitones", [])
        if len(shift) != 1 or re.fullmatch(r"-?[0-9]{1,2}", shift[0]) is None:
            return self.error(400, "반음 이동 값은 -12부터 12까지의 정수로 선택해 주세요.")
        semitones = int(shift[0])
        if not -12 <= semitones <= 12:
            return self.error(400, "반음 이동 값은 -12부터 12까지의 정수로 선택해 주세요.")

        length = self.headers.get("Content-Length", "")
        if not length.isascii() or not length.isdecimal() or len(length) > 10:
            return self.error(400, "WAV 파일을 다시 선택해 주세요.")
        size = int(length)
        if size > MAX_WAV_BYTES:
            return self.error(413, "4 MB 이하의 WAV 파일을 선택해 주세요.")

        audio = self.rfile.read(size)
        if len(audio) != size or size == 0:
            return self.error(400, "WAV 파일을 끝까지 읽을 수 없습니다.")

        with TemporaryDirectory(prefix="melodify-") as directory:
            source = Path(directory) / "input.wav"
            source.write_bytes(audio)
            try:
                samples, sample_rate = load_audio(str(source))
            except ValueError as exc:
                return self.error(422, AUDIO_ERRORS.get(str(exc), "읽을 수 없는 WAV 파일입니다."))

            if not 8_000 <= sample_rate <= 96_000:
                return self.error(422, "샘플레이트가 8~96 kHz인 WAV 파일을 선택해 주세요.")

            try:
                notes = transcribe_notes(samples, sample_rate)
                if not notes:
                    return self.error(422, "음표를 찾지 못했습니다. 음이 선명한 녹음으로 다시 시도해 주세요.")
                transposed = transpose_notes(notes, semitones)
            except ValueError:
                return self.error(422, "이 반음 값으로 일부 음표를 옮길 수 없습니다. 이동 범위를 줄여 주세요.")
            except Exception:
                logging.exception("Audio transcription failed")
                return self.error(500, "변환 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.")

            try:
                output = save_score(create_score(transposed), str(Path(directory) / "score.musicxml"))
                musicxml = Path(output).read_bytes()
            except (ValueError, OSError):
                logging.exception("MusicXML creation failed")
                return self.error(500, "악보를 저장할 수 없습니다. 다른 WAV 파일로 다시 시도해 주세요.")

        if len(musicxml) > MAX_WAV_BYTES:
            return self.error(422, "변환한 악보가 너무 큽니다. 더 짧은 음원을 사용해 주세요.")

        pitches = ",".join(str(pitch) for pitch in sorted({note["pitch"] for note in transposed}))
        return self.respond(
            200,
            musicxml,
            "application/vnd.recordare.musicxml+xml",
            **{
                "Content-Disposition": 'attachment; filename="melodify.musicxml"',
                "X-Note-Count": str(len(transposed)),
                "X-Midi-Pitches": pitches,
            },
        )
