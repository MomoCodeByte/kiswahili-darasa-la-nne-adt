"""Refresh the offline resources touched by the accessibility fixes."""

from __future__ import annotations

import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PRELOADER = ROOT / "assets" / "offline-preloader.js"

JSON_RESOURCES = (
    "assets/config.json",
    "assets/interface_translations/sw-TZ/interface_translations.json",
)

TEXT_RESOURCES = (
    "assets/table-accessibility.js",
    "pg011_sec001.html",
    "pg043_sec001.html",
)


def main() -> None:
    source = PRELOADER.read_text(encoding="utf-8-sig")
    marker = "var INLINE = "
    start = source.index(marker) + len(marker)
    inline, consumed = json.JSONDecoder().raw_decode(source[start:])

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

    print(f"Refreshed {len(JSON_RESOURCES) + len(TEXT_RESOURCES)} offline resources.")


if __name__ == "__main__":
    main()
