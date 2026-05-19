import json
from pathlib import Path
import pandas as pd

main_dir = Path('/home/pleanar/Рабочий стол/Bachelor_work/HTMLs/Original')
folders = ['RUSSIAN', 'LITERATURE', 'FINAL_ESSAY', 'RUSSIAN_EGE', 'RUSSIAN_OGE', 'FINAL_ESSAY_2', 'RUSSIAN_EGE_K24']

for folder_name in folders:
    folder = main_dir / folder_name
    
    # Проверяем существование папки
    if not folder.exists():
        print(f"Папка {folder_name} не найдена")
        continue
    
    # Читаем info.json
    info_file = folder / 'info.json'
    if not info_file.exists():
        print(f"info.json не найден в {folder_name}")
        continue
        
    with open(info_file, 'r', encoding='utf-8') as f:
        info_list = json.load(f)
    
    rows = []
    
    for info in info_list:
        work_id = info['work_id']
        work_file = folder / f'work_{work_id}.json'
        
        if work_file.exists():
            with open(work_file, 'r', encoding='utf-8') as f:
                work_data = json.load(f)
            
            row = {**info, **work_data}
            rows.append(row)
    
    if rows:
        df = pd.DataFrame(rows)
        csv_name = f"{folder_name.lower()}_dataset.csv"
        df.to_csv(main_dir / csv_name, index=False, encoding='utf-8')
        print(f"{csv_name}: {len(rows)} записей")
    else:
        print(f"Нет данных для {folder_name}")