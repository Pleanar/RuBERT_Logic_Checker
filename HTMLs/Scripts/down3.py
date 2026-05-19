import os
import re
import sys
import importlib.util
from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError
from bs4 import BeautifulSoup
import json
import asyncio
from asyncio import QueueEmpty
from typing import Optional, List, Any, Dict

main_dir = r'/home/pleanar/Рабочий стол/Bachelor_work/HTMLs'
proxy_dir = os.path.join(main_dir, 'Proxies')

class AsyncPlaywrightPool:
    def __init__(self, proxies: List[Dict], max_pages_per_proxy=2, max_proxy_fails=3):
        self.proxies = proxies
        self.max_pages_per_proxy = max_pages_per_proxy
        self.max_proxy_fails = max_proxy_fails

        self.playwright = None
        self.browser = None

        # Очередь доступных слотов: один слот = одна page на конкретном proxy
        self.proxy_slots = asyncio.Queue()

        # server -> BrowserContext
        self.contexts = {}

        # server -> количество подряд идущих фейлов
        self.proxy_fails = {}

        # Мёртвые прокси
        self.dead_proxies = set()

        self.lock = asyncio.Lock()

    async def init(self):
        self.playwright = await async_playwright().start()

        # Фиктивный глобальный proxy нужен для per-context proxy
        self.browser = await self.playwright.chromium.launch(
            headless=True,
            proxy={"server": "http://per-context"}
        )

        for proxy in self.proxies:
            server = proxy["server"]

            try:
                context = await self.browser.new_context(proxy=proxy)
                self.contexts[server] = context
                self.proxy_fails[server] = 0

                for _ in range(self.max_pages_per_proxy):
                    page = await context.new_page()
                    await self.proxy_slots.put({
                        "proxy": proxy,
                        "page": page,
                    })

            except Exception:
                self.dead_proxies.add(server)

    async def close(self):
        for context in self.contexts.values():
            try:
                await context.close()
            except Exception:
                pass

        if self.browser:
            await self.browser.close()

        if self.playwright:
            await self.playwright.stop()

    async def acquire_slot(self) -> dict:
        while True:
            slot = await self.proxy_slots.get()

            server = slot["proxy"]["server"]

            if server in self.dead_proxies:
                try:
                    await slot["page"].close()
                except Exception:
                    pass
                continue

            return slot

    async def mark_proxy_success(self, server: str):
        async with self.lock:
            self.proxy_fails[server] = 0

    async def mark_proxy_fail(self, server: str):
        async with self.lock:
            self.proxy_fails[server] = self.proxy_fails.get(server, 0) + 1

            if self.proxy_fails[server] >= self.max_proxy_fails:
                self.dead_proxies.add(server)

    async def release_slot(self, slot: dict, reuse_page: bool):
        server = slot["proxy"]["server"]

        # Если прокси уже помечен мёртвым — слот больше не возвращаем
        if server in self.dead_proxies:
            try:
                await slot["page"].close()
            except Exception:
                pass
            return

        # Если страницу можно переиспользовать — просто возвращаем слот
        if reuse_page:
            await self.proxy_slots.put(slot)
            return

        # Иначе закрываем текущую page и пытаемся открыть новую в том же context
        try:
            await slot["page"].close()
        except Exception:
            pass

        context = self.contexts.get(server)
        if context is None:
            async with self.lock:
                self.dead_proxies.add(server)
            return

        try:
            new_page = await context.new_page()
            new_slot = {
                "proxy": slot["proxy"],
                "page": new_page,
            }
            await self.proxy_slots.put(new_slot)
        except Exception:
            async with self.lock:
                self.dead_proxies.add(server)

    async def fetch_url(self, url: str) -> Optional[BeautifulSoup]:
        while True:
            slot = await self.acquire_slot()

            # Если больше нет доступных живых прокси
            if slot is None:
                return None

            page = slot["page"]
            server = slot["proxy"]["server"]
            reuse_page = True

            try:
                await page.goto(url, wait_until="domcontentloaded", timeout=30000)
                await page.wait_for_timeout(2000)

                html = await page.content()
                soup = BeautifulSoup(html, "html.parser")

                # Сигнал, что этот proxy для сайта плохой
                if "IP заблокирован" in soup.get_text():
                    await self.mark_proxy_fail(server)
                    reuse_page = False
                    continue

                # Успех: прокси жив, счётчик фейлов сбрасываем
                await self.mark_proxy_success(server)
                return soup

            except PlaywrightTimeoutError:
                await self.mark_proxy_fail(server)
                reuse_page = False
                continue

            except Exception:
                await self.mark_proxy_fail(server)
                reuse_page = False
                continue

            finally:
                await self.release_slot(slot, reuse_page=reuse_page)
    

async def fetch_urls_async(urls: List[str], max_concurrent=2) -> List[tuple[BeautifulSoup | None, str]]:
    play_pool = AsyncPlaywrightPool(proxies=PROXIES, max_pages_per_proxy=max_concurrent)
    await play_pool.init()

    results: List[Optional[tuple[BeautifulSoup | None, str]]] = [None] * len(urls)
    url_queue = asyncio.Queue()

    for idx, url in enumerate(urls):
        await url_queue.put((idx, url))

    workers_count = min(
        len(urls),
        max(1, play_pool.proxy_slots.qsize())
    )

    async def worker():
        while True:
            try:
                idx, url = await url_queue.get()
            except asyncio.CancelledError:
                break

            try:
                result = await play_pool.fetch_url(url)
                print(f"{url} OK" if result else f"{url} FAIL")
                results[idx] = (result, url)
            finally:
                url_queue.task_done()

    workers = [asyncio.create_task(worker()) for _ in range(workers_count)]

    await url_queue.join()

    for w in workers:
        w.cancel()

    await asyncio.gather(*workers, return_exceptions=True)
    await play_pool.close()

    return [item for item in results if item is not None]


def fetch_urls(urls: List[str]) -> List[tuple[BeautifulSoup | None, str]]:
    return asyncio.run(fetch_urls_async(urls))

def parse_content(soup) -> tuple[str | None, str | None]:
    relevant_block = soup.find("div", class_="article-content")
    
    text_block = relevant_block.find("div", class_="page-body", recursive=False)
    error_block = relevant_block.find("div", class_="ec-fallback", recursive=True)
    
    if text_block is None or error_block is None:
        return None, None
    
    p_text_blocks = text_block.find_all("p", recursive=False)

    essay = []
    for p in p_text_blocks:
        text = p.get_text(strip=True)
        essay.append(text)
    essay = '\n'.join(essay)


    p_comment_blocks = error_block.find_all("p", recursive=False)
    comment = []
    for p in p_comment_blocks:
        text = p.get_text(strip=True)
        comment.append(text)
    comment = '\n'.join(comment)
    
    logic = re.search(r"(?:С3К3|К5|Критерий 5)(.+?)(?:С3К4|К6|Критерий 6)", comment, re.DOTALL | re.IGNORECASE)
    if logic:
        comment = logic.group(1).strip()
        scores = re.search(r"(\d).+?(\d)", comment)
        if scores:
            score = scores.group(1)
            max_score = scores.group(2)
            if (int(score) < int(max_score)):
                return essay, comment

    return None, None

def parse_link_pages(link_info):
    urls = []
    
    print(f"Парсим {link_info['last_page']} страниц для {link_info['work_type']}...")

    pages = [link_info['link_page'].format(idx=i) for i in range(1, link_info['last_page'] + 1)]

    tuples = fetch_urls(pages)
    
    for soup, _ in tuples:
        if soup and isinstance(soup, BeautifulSoup):
            links = soup.find_all('a', href=re.compile(rf"{link_info['link_item'].split('/')[-2]}/\d+"))
            cleaned_links = []
            for link in links:
                score_element = link.find('span', class_='article-score')
                if score_element:
                    score = score_element.get_text().split('/')
                    if (int(score[0]) < int(score[1])):
                        cleaned_links.append(link)
            urls.extend([link_info['link_item'].format(idx=str(link.get('href')).split('/')[-1]) for link in cleaned_links if link.get('href')])

    return urls

links = [{
            'work_type': 'russian_ege_k24',
            'link_page': 'https://www.kritika24.ru/cat/EGJe_2013?sort=title.asc&type=soch&page={idx}',
            'last_page': 330,
            'link_item': 'https://www.kritika24.ru/page/{idx}',
            'fun': parse_content
        }]


proxy_files = os.listdir(proxy_dir)
proxy_files = [f for f in proxy_files if f.endswith(".py")]

PROXIES = []

for filename in proxy_files:
    file_path = os.path.join(proxy_dir, filename)
    module_name = os.path.splitext(filename)[0]

    spec = importlib.util.spec_from_file_location(module_name, file_path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)

    file_proxies = getattr(module, "PROXIES", [])
    if isinstance(file_proxies, list):
        PROXIES.extend(file_proxies)

print(f"Loaded {len(PROXIES)} proxies")


for link_info in links:
    output_dir = os.path.join(main_dir, 'Original', link_info['work_type'].upper())
    os.makedirs(output_dir, exist_ok=True)
    
    metainf = []
    count = 0
    
    print(f"Парсим списки для {link_info['work_type']}...")
    urls = parse_link_pages(link_info)
    print(f"Получено {len(urls)} ссылок")
    
    print(f"Парсим {len(urls)} страниц контента...")
    tuples = fetch_urls(urls)

    for soup, url in tuples:
        work_id = int(url.split('/')[-1].strip())
        
        try:
            text, errors = link_info['fun'](soup)

            if text is None or errors is None:
                continue

            filepath = os.path.join(output_dir, f"work_{work_id}.json")
            work_dict = {'work_id': work_id, 'text': text, 'errors': errors}
            with open(filepath, 'w', encoding='utf-8') as f:
                json.dump(work_dict, f, ensure_ascii=False)
            
            count += 1
            info = {
                'id': count,
                'work_id': work_id,
                'paragraphs': text.count('\n') + 1
            }
            metainf.append(info)
            print(f"{work_id} | Параграфов: {info['paragraphs']}")
        except Exception as exc:
            print(exc)
    
    with open(os.path.join(output_dir, "info.json"), 'w', encoding='utf-8') as f:
        json.dump(metainf, f, ensure_ascii=False)