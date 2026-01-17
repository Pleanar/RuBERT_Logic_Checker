import json
from pathlib import Path
import pandas as pd

main_dir = Path('/home/pleanar/Рабочий стол/Bachelor_work/HTMLs')
folders = ['RUSSIAN', 'LITERATURE', 'FINAL_ESSAY']

for folder_name in folders:
    folder = main_dir / folder_name
    
    # Читаем info.json
    with open(folder / 'info.json', 'r', encoding='utf-8') as f:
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
    
    df = pd.DataFrame(rows)
    csv_name = f"{folder_name.lower()}_dataset.csv"
    df.to_csv(main_dir / csv_name, index=False, encoding='utf-8')
    print(f"{csv_name}: {len(rows)} записей")