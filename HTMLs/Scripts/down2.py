import os
import re
from playwright.async_api import async_playwright
from bs4 import BeautifulSoup
import json
import asyncio
from typing import Optional, List, Any

main_dir = r'/home/pleanar/Рабочий стол/Bachelor_work/HTMLs/Original'

class AsyncPlaywrightPool:
    def __init__(self, max_pages=12):
        self.max_pages = max_pages
        self.playwright = None
        self.browser = None
        self.context = None
        self.free_pages = []
        self.used_pages = set()
    
    async def init(self):
        self.playwright = await async_playwright().start()
        self.browser = await self.playwright.chromium.launch(headless=True)
        self.context = await self.browser.new_context()
        for _ in range(self.max_pages):
            self.free_pages.append(await self.context.new_page())
    
    async def close(self):
        if self.browser:
            await self.browser.close()
        if self.playwright:
            await self.playwright.stop()
    
    async def get_page(self) -> Optional[Any]:
        """Получает свободную страницу"""
        if self.free_pages:
            page = self.free_pages.pop()
            self.used_pages.add(page)
            return page
        return None
    
    async def return_page(self, page):
        """Возвращает страницу в пул"""
        if page in self.used_pages:
            self.used_pages.remove(page)
            self.free_pages.append(page)
    
    async def fetch_url(self, url: str):
        """Асинхронно загружает URL"""
        page = await self.get_page()
        if not page:
            page = await self.context.new_page()
        
        try:
            await page.goto(url, wait_until='domcontentloaded', timeout=30000)
            await page.wait_for_timeout(2000)
            html = await page.content()
            soup = BeautifulSoup(html, 'html.parser')
            return soup
        finally:
            await self.return_page(page)

async def fetch_urls_async(urls: List[str], max_concurrent=3) -> List[tuple[BeautifulSoup | None, str]]:
    play_pool = AsyncPlaywrightPool(max_pages=max_concurrent)
    await play_pool.init()
    
    semaphore = asyncio.Semaphore(max_concurrent)
    
    async def fetch_single(url: str):
        async with semaphore:
            result = await play_pool.fetch_url(url)
            if ("503" in result.get_text()):
                result = None
            print(f"{url} OK" if result else f"{url} FAIL")  # DEBUG
            return (result, url)
    
    tasks = [fetch_single(url) for url in urls]
    results = await asyncio.gather(*tasks)

    await play_pool.close()
    
    return results

def fetch_urls(urls: List[str]) -> List[tuple[BeautifulSoup | None, str]]:
    return asyncio.run(fetch_urls_async(urls))

def parse_content_1(soup, work_id):
    relevant_block = soup.find("div", class_="news-detail")

    divs = relevant_block.find_all("div", recursive=False)
    
    text_block = divs[2] if len(divs) > 2 else None
    error_block = divs[5] if len(divs) > 5 else None

    if text_block is None or error_block is None:
        return None, []
    
    text = text_block.get_text()

    errors = []
    is_logical = False

    for child in error_block.children:
        if is_logical:
            if "K6" in child.get_text():
                is_logical = False
                break
            error_content = {}
            if child.name == 'div' and 'quote' in child.get('class', []):
                if (len(errors) > 0 and errors[-1]['comment'] is None):
                    errors[-1]['quote'] = errors[-1]['quote'].strip() + " ... " + child.get_text().strip()
                else:
                    error_content['id'] = str(work_id) + '_' + str(len(errors))
                    error_content['quote'] = child.get_text().strip()
                    error_content['comment'] = None
                    errors.append(error_content)
            elif child.name == 'p':
                if len(errors) > 0:
                    if errors[-1]['comment'] is None:
                        errors[-1]['comment'] = child.get_text().strip()
                    else:
                        errors[-1]['comment'] = errors[-1]['comment'].strip() + '\n' + child.get_text().strip()
        else:
            if "К5" in child.get_text():
                is_logical = True

    return text, errors

def parse_content_2(soup, work_id):
    relevant_block = soup.find("ul", class_="alx-accordion")
    relevant_block = relevant_block.find("li")

    divs = relevant_block.find_all("div", recursive=False)

    text_block = divs[3] if len(divs) > 3 else None
    error_block = divs[6] if len(divs) > 6 else None

    if text_block is None or error_block is None:
        return None, []
    
    text = text_block.get_text()

    errors = []
    is_logical = False

    for child in error_block.children:
        if is_logical:
            if "К4" in child.get_text() or "К 4" in child.get_text():
                is_logical = False
                break
            error_content = {}
            if child.name == 'div' and 'quote' in child.get('class', []):
                if (len(errors) > 0 and errors[-1]['comment'] is None):
                    errors[-1]['quote'] = errors[-1]['quote'].strip() + " ... " + child.get_text().strip()
                else:
                    error_content['id'] = str(work_id) + '_' + str(len(errors))
                    error_content['quote'] = child.get_text().strip()
                    error_content['comment'] = None
                    errors.append(error_content)
            elif child.name == 'p':
                if len(errors) > 0:
                    if errors[-1]['comment'] is None:
                        errors[-1]['comment'] = child.get_text().strip()
                    else:
                        errors[-1]['comment'] = errors[-1]['comment'].strip() + '\n' + child.get_text().strip()
        else:
            if "К3" in child.get_text():
                is_logical = True

    return text, errors

def parse_link_pages(link_info):
    urls = []
    
    print(f"Парсим {link_info['last_page']} страниц для {link_info['work_type']}...")

    pages = [link_info['link_page'].format(idx=i) for i in range(1, link_info['last_page'] + 1)]

    tuples = fetch_urls(pages)
    
    for soup, _ in tuples:
        if soup and isinstance(soup, BeautifulSoup):
            links = soup.find_all('a', href=re.compile(rf'{link_info['link_item'].split('/')[-2]}/\?ELEMENT_ID=\d+'))
            urls.extend([link_info['link_item'].format(idx=str(link.get('href')).split('=')[-1]) for link in links if link.get('href')])

    return urls

links = [{
            'work_type': 'russian_ege',
            'link_page': 'https://mogu-pisat.ru/sochinenie/ege/?PAGEN_1={idx}',
            'last_page': 110,
            'link_item': 'https://mogu-pisat.ru/sochinenie/ege/?ELEMENT_ID={idx}',
            'fun': parse_content_1
        },{
            'work_type': 'russian_oge',
            'link_page': 'https://mogu-pisat.ru/sochinenie/oge/?PAGEN_1={idx}',
            'last_page': 110,
            'link_item': 'https://mogu-pisat.ru/sochinenie/oge/?ELEMENT_ID={idx}',
            'fun': parse_content_1
        },{
            'work_type': 'final_essay_2',
            'link_page': 'https://mogu-pisat.ru/sochinenie/?PAGEN_1={idx}',
            'last_page': 93,
            'link_item': 'https://mogu-pisat.ru/sochinenie/?ELEMENT_ID={idx}',
            'fun': parse_content_2
        }]

for link_info in links:
    output_dir = os.path.join(main_dir, link_info['work_type'].upper())
    os.makedirs(output_dir, exist_ok=True)
    
    metainf = []
    count = 0
    
    print(f"Парсим списки для {link_info['work_type']}...")
    urls = parse_link_pages(link_info)
    print(f"Получено {len(urls)} ссылок")
    
    print(f"Парсим {len(urls)} страниц контента...")
    tuples = fetch_urls(urls)

    for soup, url in tuples:
        work_id = int(url.split('=')[-1].strip())
        
        try:
            text, errors = link_info['fun'](soup, work_id)
            
            if text and len(errors) > 0:
                filepath = os.path.join(output_dir, f"work_{work_id}.json")
                work_dict = {'work_id': work_id, 'text': text, 'errors': errors}
                with open(filepath, 'w', encoding='utf-8') as f:
                    json.dump(work_dict, f, ensure_ascii=False)
                
                count += 1
                info = {
                    'id': count,
                    'work_id': work_id,
                    'paragraphs': text.count('\n') + 1,
                    'errors': len(errors)
                }
                metainf.append(info)
                print(f"{work_id} | Параграфов: {info['paragraphs']} | Ошибок: {info['errors']}")
        except Exception as exc:
            print(exc)
    
    with open(os.path.join(output_dir, "info.json"), 'w', encoding='utf-8') as f:
        json.dump(metainf, f, ensure_ascii=False)