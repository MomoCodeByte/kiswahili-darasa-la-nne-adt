"""Refresh the offline resources touched by the accessibility fixes."""

from __future__ import annotations

import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PRELOADER = ROOT / "assets" / "offline-preloader-data.js"
TIMECODE_BUNDLE = ROOT / "assets" / "offline-timecodes.js"
TIMECODE_KEY = "./content/i18n/sw-TZ/timecode/timecode_output.json"

JSON_RESOURCES = (
    "assets/config.json",
    "assets/interface_translations/sw-TZ/interface_translations.json",
    "content/i18n/sw-TZ/videos.json",
)

TEXT_RESOURCES = (
    "assets/book-consistency.css",
    "assets/table-accessibility.js",
    "assets/inclusive-language.js",
    "assets/accessibility-foundation.js",
    "pg003_sec001.html",
    "pg004_sec001.html",
    "pg005_sec001.html",
    "pg006_sec001.html",
    "pg007_sec001.html",
    "pg008_sec001.html",
    "pg009_sec001.html",
    "pg010_sec001.html",
    "pg011_sec001.html",
    "pg043_sec001.html",
)


def main() -> None:
    source = PRELOADER.read_text(encoding="utf-8-sig")
    marker = "var INLINE = "
    start = source.index(marker) + len(marker)
    inline, consumed = json.JSONDecoder().raw_decode(source[start:])

    timecodes = inline.pop(TIMECODE_KEY, None)
    if timecodes is None:
        bundle_source = TIMECODE_BUNDLE.read_text(encoding="utf-8-sig")
        bundle_marker = "window.__ADT_OFFLINE_TIMECODES__ = "
        bundle_start = bundle_source.index(bundle_marker) + len(bundle_marker)
        timecodes, _ = json.JSONDecoder().raw_decode(bundle_source[bundle_start:])

    for relative_path in JSON_RESOURCES:
        inline[f"./{relative_path}"] = json.loads(
            (ROOT / relative_path).read_text(encoding="utf-8")
        )

    for relative_path in TEXT_RESOURCES:
        inline[f"./{relative_path}"] = (ROOT / relative_path).read_text(
            encoding="utf-8"
        )

    payload = json.dumps(inline, ensure_ascii=False, separators=(",", ":"))
    PRELOADER.write_text(
        source[:start] + payload + source[start + consumed :],
        encoding="utf-8",
    )
    TIMECODE_BUNDLE.write_text(
        "// Loaded lazily on file:// so the reader can start without parsing "
        "the full timing map.\nwindow.__ADT_OFFLINE_TIMECODES__ = "
        + json.dumps(timecodes, ensure_ascii=False, separators=(",", ":"))
        + ";\n",
        encoding="utf-8",
    )

    print(
        f"Refreshed {len(JSON_RESOURCES) + len(TEXT_RESOURCES)} offline resources "
        "and split the timecode map for lazy file:// loading."
    )


if __name__ == "__main__":
    main()
