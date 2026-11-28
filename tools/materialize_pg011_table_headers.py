"""Add static table header semantics to page 11 without changing its layout."""

from __future__ import annotations

import re
from pathlib import Path

from lxml import etree, html


ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "pg011_sec001.html"


def replace_cell(row, index: int, tag: str, **attributes):
    old = row[index]
    new = etree.Element(tag)
    new.attrib.update(old.attrib)
    new.attrib.update(attributes)
    new.text = old.text
    for child in list(old):
        old.remove(child)
        new.append(child)
    new.tail = old.tail
    row.replace(old, new)
    return new


def add_class(element, *names: str) -> None:
    classes = element.get("class", "").split()
    for name in names:
        if name not in classes:
            classes.append(name)
    element.set("class", " ".join(classes))


def add_caption(table, text: str) -> None:
    caption = etree.Element("caption", {"class": "sr-only"})
    caption.text = text
    table.insert(0, caption)


def add_sentence_headers(table) -> None:
    table.set("id", "pg011-sentence-table")
    add_caption(
        table,
        "Vipande vya sentensi vya kuchanganya ili kutunga sentensi kamili.",
    )

    body = table.xpath("./tbody")[0]
    head = etree.Element("thead", {"class": "sr-only"})
    head_row = etree.SubElement(head, "tr")
    for index, label in enumerate(
        ("Mwanzo wa sentensi", "Neno la kulinganisha", "Mwisho wa sentensi"),
        start=1,
    ):
        cell = etree.SubElement(
            head_row,
            "th",
            {"scope": "col", "id": f"pg011-sentence-table-column-{index}"},
        )
        cell.text = label
    table.insert(table.index(body), head)

    for row_index, row in enumerate(body.xpath("./tr"), start=1):
        row_header = replace_cell(
            row,
            0,
            "th",
            scope="row",
            id=f"pg011-sentence-table-row-{row_index}",
        )
        add_class(row_header, "font-normal", "text-left")
        for column_index, cell in enumerate(row[1:], start=2):
            cell.set(
                "headers",
                f"{row_header.get('id')} pg011-sentence-table-column-{column_index}",
            )


def add_number_headers(table) -> None:
    table.set("id", "pg011-number-table")
    add_caption(table, "Jedwali la kuandika umoja au wingi wa maneno.")

    body = table.xpath("./tbody")[0]
    header_row = body.xpath("./tr")[0]
    body.remove(header_row)
    head = etree.Element("thead")
    head.append(header_row)
    table.insert(table.index(body), head)

    labels = ("Aina ya jibu", "Umoja", "Wingi")
    for column_index, label in enumerate(labels, start=1):
        header = replace_cell(
            header_row,
            column_index - 1,
            "th",
            scope="col",
            id=f"pg011-number-table-column-{column_index}",
        )
        add_class(header, "text-left")
        if not "".join(header.itertext()).strip():
            hidden = etree.SubElement(header, "span", {"class": "sr-only"})
            hidden.text = label

    for row_index, row in enumerate(body.xpath("./tr"), start=1):
        row_header = replace_cell(
            row,
            0,
            "th",
            scope="row",
            id=f"pg011-number-table-row-{row_index}",
        )
        add_class(row_header, "text-left")
        if not "".join(row_header.itertext()).strip():
            hidden = etree.SubElement(row_header, "span", {"class": "sr-only"})
            hidden.text = "Mfano wa pili" if row_index == 2 else f"Swali la {row_index}"
        for column_index, cell in enumerate(row[1:], start=2):
            cell.set(
                "headers",
                f"{row_header.get('id')} pg011-number-table-column-{column_index}",
            )


def main() -> None:
    source = PAGE.read_text(encoding="utf-8")
    if 'id="pg011-sentence-table"' in source:
        print("Page 11 table headers are already materialized.")
        return

    matches = list(re.finditer(r"<table\b.*?</table>", source, flags=re.DOTALL))
    if len(matches) != 2:
        raise RuntimeError(f"Expected two tables on page 11, found {len(matches)}")

    replacements = []
    for index, match in enumerate(matches):
        table = html.fromstring(match.group(0))
        if index == 0:
            add_sentence_headers(table)
        else:
            add_number_headers(table)
        replacements.append(
            html.tostring(table, encoding="unicode", method="html", pretty_print=False)
        )

    for match, replacement in reversed(list(zip(matches, replacements))):
        source = source[: match.start()] + replacement + source[match.end() :]

    PAGE.write_text(source, encoding="utf-8")
    print("Materialized page 11 captions, column headers, and row headers.")


if __name__ == "__main__":
    main()
