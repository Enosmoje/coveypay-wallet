"""Builds public/coveypay-safety-api-reference.pdf from /developers/reference.

Run against a local production build:  npm run build && PORT=3100 npm start
then:  python3 scripts/api-reference-pdf.py [http://localhost:3100]
"""
import asyncio, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3100"
OUT = "public/coveypay-safety-api-reference.pdf"
FOOT = (
    '<div style="width:100%;font-size:8px;color:#64748b;padding:0 14mm;display:flex;justify-content:space-between;font-family:sans-serif">'
    '<span>CoveyPay Safety API reference · coveypay.co.za/developers/reference</span>'
    '<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>'
)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({"executable_path": "/usr/bin/google-chrome"} if __import__("os").path.exists("/usr/bin/google-chrome") else {}))
        pg = await b.new_page()
        await pg.goto(f"{BASE}/developers/reference", wait_until="networkidle")
        await pg.emulate_media(media="print")
        await pg.pdf(path=OUT, format="A4", print_background=True, display_header_footer=True,
                     header_template="<span></span>", footer_template=FOOT,
                     margin={"top": "14mm", "bottom": "16mm", "left": "14mm", "right": "14mm"},
                     outline=True, tagged=True)
        await b.close()
    print("wrote", OUT)

asyncio.run(main())
