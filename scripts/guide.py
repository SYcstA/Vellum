"""Make docs/Vellum-Guide.pdf from docs/GUIDE.md. Run: python scripts/guide.py
Needs Python's playwright with Chromium. The version comes from package.json, so only GUIDE.md is edited by hand."""
import base64, datetime, html, json, pathlib, re

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
CSS = """
@page { size: A4; margin: 18mm 17mm 17mm }
body { font: 10.2pt/1.5 "Segoe UI", Arial, sans-serif; color: #1b1b22; margin: 0 }
header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #5b5bf0; padding-bottom: 10px; margin-bottom: 14px }
header img { width: 42px } header p { margin: 0; color: #55555f; font-size: 9.5pt }
h1 { font-size: 20pt; line-height: 1.2; margin: 0 } h2 { font-size: 14pt; margin: 20px 0 6px; color: #3a3ac2 }
h3 { font-size: 11pt; margin: 13px 0 4px } h2, h3, p:has(+ table) { break-after: avoid }
p, ul, ol { margin: 5px 0 } li { margin: 2px 0 } ul, ol { padding-left: 20px }
table { border-collapse: collapse; width: 100%; margin: 6px 0 10px; font-size: 9.3pt } tr { break-inside: avoid }
th, td { text-align: left; vertical-align: top; border: 1px solid #d5d5de; padding: 4px 7px } th { background: #eeeefb }
td:first-child { width: 30% } thead { display: table-header-group }
code { font: 8.8pt Consolas, monospace; background: #f1f1f5; padding: 0 3px; border-radius: 3px; overflow-wrap: anywhere }
"""


def inline(text: str) -> str:
    # Code is set aside first: stars in it stay stars, and bold may have code in it.
    code = []
    text = re.sub(r"`([^`]+)`", lambda m: code.append(m[1]) or f"\0{len(code) - 1}\0", html.escape(text, quote=False))
    return re.sub(r"\0(\d+)\0", lambda m: f"<code>{code[int(m[1])]}</code>", re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text))


def page(markdown: str) -> str:
    """Only what GUIDE.md uses: headings, paragraphs, lists of one level and tables."""
    out = []
    for block in re.split(r"\n\s*\n", markdown.strip()):
        lines = block.split("\n")
        if m := re.match(r"(#{1,3}) (.+)", block):
            out.append(f"<h{len(m[1])}>{inline(m[2])}</h{len(m[1])}>")
        elif block.startswith("|"):
            rows = [[inline(c.strip()) for c in line.strip("|").split("|")] for line in lines if not re.fullmatch(r"[|\-: ]+", line)]
            row = lambda cells, tag: "<tr>" + "".join(f"<{tag}>{c}</{tag}>" for c in cells) + "</tr>"
            out.append(f"<table><thead>{row(rows[0], 'th')}</thead><tbody>{''.join(row(r, 'td') for r in rows[1:])}</tbody></table>")
        elif re.match(r"- |\d+\. ", block):
            tag = "ul" if block[0] == "-" else "ol"
            out.append(f"<{tag}>" + "".join(f"<li>{inline(re.sub(r'^(- |[0-9]+[.] )', '', line))}</li>" for line in lines) + f"</{tag}>")
        else:
            out.append(f"<p>{inline(' '.join(lines))}</p>")
    return "\n".join(out)


def main() -> None:
    version = json.loads((ROOT / "package.json").read_text("utf-8"))["version"]
    title, body = (ROOT / "docs" / "GUIDE.md").read_text("utf-8").split("\n", 1)
    logo = base64.b64encode((ROOT / "logo.svg").read_bytes()).decode()
    head = f'<header><img src="data:image/svg+xml;base64,{logo}"><div><h1>{inline(title[2:])}</h1><p>Versi {version} · diperbarui {datetime.date.today().isoformat()}</p></div></header>'
    with sync_playwright() as p:
        browser = p.chromium.launch()
        tab = browser.new_page()
        tab.set_content(f'<!doctype html><html lang="id"><meta charset="utf-8"><title>{html.escape(title[2:])}</title><style>{CSS}</style>{head}{page(body)}')
        foot = f'<div style="font:8px Segoe UI;color:#777;width:100%;text-align:center">Vellum {version} · <span class="pageNumber"></span> / <span class="totalPages"></span></div>'
        tab.pdf(path=str(ROOT / "docs" / "Vellum-Guide.pdf"), prefer_css_page_size=True, print_background=True, display_header_footer=True, header_template="<span></span>", footer_template=foot, tagged=True, outline=True)
        browser.close()


if __name__ == "__main__":
    main()
