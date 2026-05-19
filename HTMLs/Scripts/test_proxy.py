import json
import asyncio
import os
from pathlib import Path
from typing import Any
from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError
from tqdm.asyncio import tqdm_asyncio


main_dir = r'/home/pleanar/Рабочий стол/Bachelor_work/HTMLs/Proxies'


INPUT_FILE = Path(os.path.join(main_dir, "proxy-list_2.json"))
OUTPUT_FILE = Path(os.path.join(main_dir, "working_proxies_2.py"))
TEST_URL = "https://httpbin.org/ip"
MAX_CONCURRENT = 16
TIMEOUT_MS = 12000
HEADLESS = True



async def test_proxy(playwright: Any, proxy: dict, semaphore: asyncio.Semaphore):
    async with semaphore:
        server = proxy.get("proxy")
        if not server:
            return None

        browser = None
        context = None

        try:
            browser = await playwright.chromium.launch(
                headless=HEADLESS,
                proxy={"server": server}
            )
            context = await browser.new_context()
            page = await context.new_page()

            await page.goto(TEST_URL, wait_until="domcontentloaded", timeout=TIMEOUT_MS)
            body = await page.text_content("body")

            if body:
                return {"server": server}
            return None

        except PlaywrightTimeoutError:
            return None
        except Exception:
            return None
        finally:
            if context:
                try:
                    await context.close()
                except Exception:
                    pass
            if browser:
                try:
                    await browser.close()
                except Exception:
                    pass



async def main():
    proxies_raw = json.loads(INPUT_FILE.read_text(encoding="utf-8"))
    semaphore = asyncio.Semaphore(MAX_CONCURRENT)

    async with async_playwright() as playwright:
        tasks = [test_proxy(playwright, proxy, semaphore) for proxy in proxies_raw]
        # <- Убираем return_exceptions=False
        results = await tqdm_asyncio.gather(*tasks)

    working = [item for item in results if item]

    lines = ["PROXIES = ["]
    for item in working:
        lines.append(f'    {{"server": "{item["server"]}"}},')
    lines.append("]")

    OUTPUT_FILE.write_text("\n".join(lines), encoding="utf-8")
    print(f"✅ Рабочих прокси: {len(working)} из {len(proxies_raw)}")
    print(f"📄 Результат сохранён в {OUTPUT_FILE}")



if __name__ == "__main__":
    asyncio.run(main())