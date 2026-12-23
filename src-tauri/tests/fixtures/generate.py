#!/usr/bin/env python3
"""Erzeugt die winzigen Audio-Fixtures für die Rust-Tests (`sample.<format>`).

Alle Dateien sind selbst erzeugte Stille (kein fremdes Material, daher keine Lizenzfragen) und je
ca. 1 Sekunde lang. Sie tragen KEINE Tags: die Tests schreiben die Tags zur Laufzeit mit lofty in
eine Kopie (siehe `src/local/testutil.rs`).

  - wav, aiff, mp3, flac, ogg (Vorbis), opus: reine Python-Standardbibliothek (Container von Hand).
  - m4a, aac: macOS `afconvert` (AAC in MP4 bzw. ADTS) aus einer erzeugten WAV-Datei.

Aufruf (nur nötig, wenn die Fixtures neu erzeugt werden sollen):
    python3 -I src-tauri/tests/fixtures/generate.py
"""

import struct
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
RATE = 8000
SECONDS = 1


def write_wav(path: Path) -> None:
    samples = RATE * SECONDS
    data = bytes([128]) * samples  # 8 Bit unsigned, Stille
    fmt = struct.pack("<HHIIHH", 1, 1, RATE, RATE, 1, 8)
    body = b"WAVE" + b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"data" + struct.pack("<I", len(data)) + data
    path.write_bytes(b"RIFF" + struct.pack("<I", len(body)) + body)


def extended80(value: int) -> bytes:
    """80-Bit-IEEE-Extended für ganzzahlige Abtastraten."""
    exponent = value.bit_length() - 1
    mantissa = value << (63 - exponent)
    return struct.pack(">HQ", 0x3FFF + exponent, mantissa)


def write_aiff(path: Path) -> None:
    frames = RATE * SECONDS
    comm = struct.pack(">hIh", 1, frames, 8) + extended80(RATE)
    ssnd_data = struct.pack(">II", 0, 0) + bytes(frames)
    body = b"AIFF" + b"COMM" + struct.pack(">I", len(comm)) + comm + b"SSND" + struct.pack(">I", len(ssnd_data)) + ssnd_data
    path.write_bytes(b"FORM" + struct.pack(">I", len(body)) + body)


def write_mp3(path: Path) -> None:
    # MPEG-2 Layer III, 32 kbit/s, 22,05 kHz, Mono: Frame = 72 * 32000 / 22050 = 104 Byte, 576 Samples.
    header = bytes([0xFF, 0xF3, 0x40, 0xC0])
    frame = header + bytes(104 - len(header))
    frames = 40  # 40 * 576 / 22050 = 1,04 s
    path.write_bytes(frame * frames)


def write_flac(path: Path) -> None:
    total_samples = RATE * SECONDS
    # STREAMINFO: 16+16 Bit Blockgröße, 24+24 Bit Framegröße, 20 Bit Rate, 3 Bit Kanäle-1, 5 Bit Tiefe-1, 36 Bit Samples
    packed = (RATE << 44) | (0 << 41) | (7 << 36) | total_samples
    streaminfo = struct.pack(">HH", 4096, 4096) + bytes(6) + struct.pack(">Q", packed) + bytes(16)
    assert len(streaminfo) == 34, len(streaminfo)
    path.write_bytes(b"fLaC" + bytes([0x80]) + struct.pack(">I", 34)[1:] + streaminfo)


def ogg_crc(data: bytes) -> int:
    crc = 0
    for byte in data:
        crc ^= byte << 24
        for _ in range(8):
            crc = ((crc << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if crc & 0x80000000 else (crc << 1) & 0xFFFFFFFF
    return crc


def ogg_page(packets: list[bytes], serial: int, sequence: int, granule: int, flags: int) -> bytes:
    segments = bytearray()
    for packet in packets:
        length = len(packet)
        while length >= 255:
            segments.append(255)
            length -= 255
        segments.append(length)
    header = b"OggS" + struct.pack("<BBqIII", 0, flags, granule, serial, sequence, 0) + bytes([len(segments)]) + bytes(segments)
    page = header + b"".join(packets)
    crc = ogg_crc(page)
    return page[:22] + struct.pack("<I", crc) + page[26:]


def write_ogg(path: Path) -> None:
    ident = b"\x01vorbis" + struct.pack("<IBIiii", 0, 1, RATE, 0, 16000, 0) + bytes([0xB8, 0x01])
    vendor = b"coda-fixture"
    comment = b"\x03vorbis" + struct.pack("<I", len(vendor)) + vendor + struct.pack("<I", 0) + b"\x01"
    setup = b"\x05vorbis" + bytes(32)
    audio = bytes(16)
    pages = [
        ogg_page([ident], 1, 0, 0, 0x02),
        ogg_page([comment, setup], 1, 1, 0, 0x00),
        ogg_page([audio], 1, 2, RATE * SECONDS, 0x04),
    ]
    path.write_bytes(b"".join(pages))


def write_opus(path: Path) -> None:
    head = b"OpusHead" + struct.pack("<BBHIhB", 1, 1, 312, RATE, 0, 0)
    vendor = b"coda-fixture"
    tags = b"OpusTags" + struct.pack("<I", len(vendor)) + vendor + struct.pack("<I", 0)
    audio = bytes([0xF8, 0xFF, 0xFE])
    pages = [
        ogg_page([head], 1, 0, 0, 0x02),
        ogg_page([tags], 1, 1, 0, 0x00),
        ogg_page([audio], 1, 2, 48000 * SECONDS + 312, 0x04),
    ]
    path.write_bytes(b"".join(pages))


def write_m4a(path: Path, wav: Path) -> None:
    subprocess.run(
        ["afconvert", "-f", "m4af", "-d", "aac", "-b", "16000", str(wav), str(path)],
        check=True,
    )


def write_aac(path: Path, wav: Path) -> None:
    # Rohes AAC im ADTS-Container (Endung .aac)
    subprocess.run(
        ["afconvert", "-f", "adts", "-d", "aac", "-b", "16000", str(wav), str(path)],
        check=True,
    )


def write_tone_wav(path: Path, rate: int) -> None:
    """16-Bit-Mono-WAV mit leisem 440-Hz-Ton (AAC braucht 16 Bit; echte Frames statt Minimal-Frames)."""
    import math

    pcm = b"".join(struct.pack("<h", int(3000 * math.sin(2 * math.pi * 440 * n / rate))) for n in range(rate * SECONDS))
    fmt = struct.pack("<HHIIHH", 1, 1, rate, rate * 2, 2, 16)
    body = b"WAVE" + b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"data" + struct.pack("<I", len(pcm)) + pcm
    path.write_bytes(b"RIFF" + struct.pack("<I", len(body)) + body)


def main() -> int:
    write_wav(HERE / "sample.wav")
    write_aiff(HERE / "sample.aiff")
    write_mp3(HERE / "sample.mp3")
    write_flac(HERE / "sample.flac")
    write_ogg(HERE / "sample.ogg")
    write_opus(HERE / "sample.opus")
    with tempfile.TemporaryDirectory() as tmp:
        wav8 = Path(tmp) / "in8.wav"
        wav44 = Path(tmp) / "in44.wav"
        write_tone_wav(wav8, RATE)
        write_tone_wav(wav44, 44100)  # lofty liest ADTS-AAC erst ab realistischen Frames/Abtastraten zuverlässig
        write_m4a(HERE / "sample.m4a", wav8)
        write_aac(HERE / "sample.aac", wav44)
    for path in sorted(HERE.glob("sample.*")):
        print(f"{path.name}: {path.stat().st_size} Byte")
    return 0


if __name__ == "__main__":
    sys.exit(main())
