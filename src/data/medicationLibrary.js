// Common anti-seizure medications (ASMs) and rescue medications used in
// Hong Kong (PLAN18 M25). Search matches generic, brand, zh-HK, and zh-CN
// names case-insensitively.
export const MEDICATION_LIBRARY = [
  { id: 'levetiracetam', generic: 'Levetiracetam', brand: 'Keppra', zhHK: '左乙拉西坦', zhCN: '左乙拉西坦', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'valproate', generic: 'Sodium Valproate', brand: 'Epilim', zhHK: '丙戊酸鈉', zhCN: '丙戊酸钠', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'lamotrigine', generic: 'Lamotrigine', brand: 'Lamictal', zhHK: '拉莫三嗪', zhCN: '拉莫三嗪', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'carbamazepine', generic: 'Carbamazepine', brand: 'Tegretol', zhHK: '卡馬西平', zhCN: '卡马西平', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'oxcarbazepine', generic: 'Oxcarbazepine', brand: 'Trileptal', zhHK: '奧卡西平', zhCN: '奥卡西平', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'topiramate', generic: 'Topiramate', brand: 'Topamax', zhHK: '托吡酯', zhCN: '托吡酯', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'phenytoin', generic: 'Phenytoin', brand: 'Dilantin', zhHK: '苯妥英鈉', zhCN: '苯妥英钠', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'phenobarbital', generic: 'Phenobarbital', brand: 'Luminal', zhHK: '苯巴比妥', zhCN: '苯巴比妥', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'clobazam', generic: 'Clobazam', brand: 'Frisium', zhHK: '氯巴占', zhCN: '氯巴占', defaultUnit: 'mg', category: 'both' },
  { id: 'clonazepam', generic: 'Clonazepam', brand: 'Rivotril', zhHK: '氯硝西泮', zhCN: '氯硝西泮', defaultUnit: 'mg', category: 'both' },
  { id: 'lacosamide', generic: 'Lacosamide', brand: 'Vimpat', zhHK: '拉考沙胺', zhCN: '拉考沙胺', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'perampanel', generic: 'Perampanel', brand: 'Fycompa', zhHK: '吡崙帕奈', zhCN: '吡仑帕奈', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'zonisamide', generic: 'Zonisamide', brand: 'Zonegran', zhHK: '唑尼沙胺', zhCN: '唑尼沙胺', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'brivaracetam', generic: 'Brivaracetam', brand: 'Briviact', zhHK: '布瓦西坦', zhCN: '布瓦西坦', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'pregabalin', generic: 'Pregabalin', brand: 'Lyrica', zhHK: '普瑞巴林', zhCN: '普瑞巴林', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'gabapentin', generic: 'Gabapentin', brand: 'Neurontin', zhHK: '加巴噴丁', zhCN: '加巴喷丁', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'ethosuximide', generic: 'Ethosuximide', brand: 'Zarontin', zhHK: '乙琥胺', zhCN: '乙琥胺', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'vigabatrin', generic: 'Vigabatrin', brand: 'Sabril', zhHK: '氨己烯酸', zhCN: '氨己烯酸', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'rufinamide', generic: 'Rufinamide', brand: 'Inovelon', zhHK: '盧非醯胺', zhCN: '卢非酰胺', defaultUnit: 'mg', category: 'maintenance' },
  { id: 'cannabidiol', generic: 'Cannabidiol', brand: 'Epidiolex', zhHK: '大麻二酚', zhCN: '大麻二酚', defaultUnit: 'ml', category: 'maintenance' },
  { id: 'midazolam-buccal', generic: 'Buccal Midazolam', brand: 'Buccolam / Epistatus', zhHK: '咪達唑侖口腔凝膠', zhCN: '咪达唑仑口腔凝胶', defaultUnit: 'mg', category: 'rescue' },
  { id: 'diazepam-rectal', generic: 'Rectal Diazepam', brand: 'Stesolid', zhHK: '地西泮直腸灌腸劑', zhCN: '地西泮直肠灌肠剂', defaultUnit: 'mg', category: 'rescue' },
];

export function formatLibraryDisplayName(item, locale = 'zh-HK') {
  const base = `${item.generic} (${item.brand})`;
  if (locale === 'en') return base;
  const local = locale === 'zh-CN' ? item.zhCN : item.zhHK;
  return `${base} ${local}`;
}

export function searchMedicationLibrary(query) {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return MEDICATION_LIBRARY;
  return MEDICATION_LIBRARY.filter((item) =>
    [item.generic, item.brand, item.zhHK, item.zhCN].some((field) => field.toLowerCase().includes(q)),
  );
}
