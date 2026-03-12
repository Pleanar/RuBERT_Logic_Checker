import os
import requests
import re
from bs4 import BeautifulSoup
import json
from concurrent.futures import ThreadPoolExecutor, as_completed

main_dir = r'/home/pleanar/Рабочий стол/Bachelor_work/HTMLs/Original'
out_of = re.compile(r"\s+из\s+")
spaces = re.compile(r"\s+")

def parse_content(response):
    soup = BeautifulSoup(response.content, 'html.parser')

    text_block = soup.find("div", class_="o-box-work-text")
    error_block = soup.find("div", class_="errors-list")
    criteria_block = soup.find("div", class_="o-box-work-criteria")

    errors = []
    if error_block:
        for error in error_block.find_all("div", class_="o-box-work-error", recursive=False):
            error_content = {}
            error_content['id'] = error.get("data-error-num")
            error_content['exists'] = False
            for element in error.contents:
                if element.name == 'div' and 'o-box-work-error-title' in element.get('class', []):
                    error_content['title'] = element.get_text()
                elif element.name == 'div' and 'o-box-work-error-text' in element.get('class', []):
                    error_content['content'] = element.get_text()
            errors.append(error_content)

    paragraphs = []
    if text_block:
        error_idx = 0
        for p in text_block.find_all("p", recursive=False):
            paragraph = []
            for element in p.contents:
                element_text = element.get_text()

                if element.name == 'span' and 'text-error' in element.get('class', []):
                    if errors[error_idx]['id'] == element.get('data-error-num'):
                        errors[error_idx]['exists'] = True
                        element_text = f"<err idx={errors[error_idx]['id']}>{element_text}</err>"
                    else:
                        element_text = f"<err idx={element.get('data-error-num')}?>{element_text}</err>"
                    error_idx += 1

                paragraph.append(element_text)
            
            paragraphs.append(''.join(paragraph))
    
    criterias = []
    if criteria_block:
        criteria_block = criteria_block.find("ul")
        if criteria_block:
            for criteria in criteria_block.find_all("li", recursive=False):
                criteria_content = {}
                for element in criteria.contents:
                    if element.name == 'span' and 't1' in element.get('class', []):
                        criteria_content['label'] = element.get_text()

                    elif element.name == 'span' and 't2' in element.get('class', []):
                        criteria_content['description'] = element.get_text()
                    
                    elif element.name == 'span' and 't3' in element.get('class', []):
                        scores = re.split(out_of, element.get_text())
                        if (len(scores) != 2):
                            raise Exception(f"Parsing error: criteria {element.get_text()} -> {scores}")
                        criteria_content['score'] = scores[0]
                        criteria_content['max_score'] = scores[1]
                if 'label' in criteria_content:
                    criterias.append(criteria_content)

    text = ""

    for par in paragraphs:
        par = re.sub(spaces, ' ', par)
        par = par.strip()
        text = text + par + '\n'

    text = text.strip()

    return text, errors, criterias

def fetch_url(url):
    try:
        resp = requests.get(url, timeout=10)
        resp.raise_for_status()
        return resp
    except:
        return None

links = [{
            'work_type': 'russian',
            'link_temp': 'https://neznaika.info/check/rus-write/{idx}.html',
            'latest_work_id': 36028
        },{
            'work_type': 'literature',
            'link_temp': 'https://neznaika.info/check/lit-write/{idx}.html',
            'latest_work_id': 35987
        },{
            'work_type': 'final_essay',
            'link_temp': 'https://neznaika.info/check/itog-write/{idx}.html',
            'latest_work_id': 35820
        }]

for link_info in links:
    output_dir = os.path.join(main_dir, link_info['work_type'].upper())
    os.makedirs(output_dir, exist_ok=True)
    
    metainf = []
    count = 0
    
    urls = [link_info['link_temp'].format(idx=i) 
            for i in range(link_info['latest_work_id'], 0, -1)]
    
    with ThreadPoolExecutor(max_workers=12) as executor:
        futures = {executor.submit(fetch_url, url): url for url in urls}
        
        for future in as_completed(futures):
            url = futures[future]
            work_id = int((url.split('/')[-1]).split('.')[0])
            
            response = future.result()
            if not response:
                continue
            
            try:
                text, errors, criterias = parse_content(response)
                
                if text and len(errors) > 0 and len(criterias) > 0:
                    filepath = os.path.join(output_dir, f"work_{work_id}.json")
                    work_dict = {'work_id': work_id, 'text': text, 'errors': errors, 'criterias': criterias}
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