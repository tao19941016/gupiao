/**
 * 第一版真实数据小池子（50 只，5 个申万一级行业，每行业 10 只）。
 * 选择 10 只/行业是为了让“行业名额 = 行业内全部 A 股 × 10%，向下取整”
 * 在小池阶段也能得到 ≥1 个名额，从而跑通完整漏斗；
 * 扩全市场后分母改为真实行业成分数，本清单只作为评分样本。
 * 股票代码与名称是人工选定的样本清单，不参与任何指标计算。
 */
export const STOCK_POOL = [
  // 食品饮料
  { code: '600519', name: '贵州茅台', exchange: 'SH' },
  { code: '000858', name: '五粮液', exchange: 'SZ' },
  { code: '000568', name: '泸州老窖', exchange: 'SZ' },
  { code: '600809', name: '山西汾酒', exchange: 'SH' },
  { code: '002304', name: '洋河股份', exchange: 'SZ' },
  { code: '600887', name: '伊利股份', exchange: 'SH' },
  { code: '603288', name: '海天味业', exchange: 'SH' },
  { code: '600600', name: '青岛啤酒', exchange: 'SH' },
  { code: '603345', name: '安井食品', exchange: 'SH' },
  { code: '002507', name: '涪陵榨菜', exchange: 'SZ' },
  // 银行
  { code: '600036', name: '招商银行', exchange: 'SH' },
  { code: '000001', name: '平安银行', exchange: 'SZ' },
  { code: '601166', name: '兴业银行', exchange: 'SH' },
  { code: '601398', name: '工商银行', exchange: 'SH' },
  { code: '601288', name: '农业银行', exchange: 'SH' },
  { code: '601939', name: '建设银行', exchange: 'SH' },
  { code: '601988', name: '中国银行', exchange: 'SH' },
  { code: '600000', name: '浦发银行', exchange: 'SH' },
  { code: '600016', name: '民生银行', exchange: 'SH' },
  { code: '601818', name: '光大银行', exchange: 'SH' },
  // 医药生物
  { code: '600276', name: '恒瑞医药', exchange: 'SH' },
  { code: '300760', name: '迈瑞医疗', exchange: 'SZ' },
  { code: '000538', name: '云南白药', exchange: 'SZ' },
  { code: '600196', name: '复星医药', exchange: 'SH' },
  { code: '000963', name: '华东医药', exchange: 'SZ' },
  { code: '600436', name: '片仔癀', exchange: 'SH' },
  { code: '000661', name: '长春高新', exchange: 'SZ' },
  { code: '603259', name: '药明康德', exchange: 'SH' },
  { code: '300347', name: '泰格医药', exchange: 'SZ' },
  { code: '002821', name: '凯莱英', exchange: 'SZ' },
  // 电子
  { code: '002415', name: '海康威视', exchange: 'SZ' },
  { code: '002475', name: '立讯精密', exchange: 'SZ' },
  { code: '000725', name: '京东方A', exchange: 'SZ' },
  { code: '603501', name: '韦尔股份', exchange: 'SH' },
  { code: '002371', name: '北方华创', exchange: 'SZ' },
  { code: '002049', name: '紫光国微', exchange: 'SZ' },
  { code: '300782', name: '卓胜微', exchange: 'SZ' },
  { code: '600584', name: '长电科技', exchange: 'SH' },
  { code: '002241', name: '歌尔股份', exchange: 'SZ' },
  { code: '600703', name: '三安光电', exchange: 'SH' },
  // 电力设备
  { code: '300750', name: '宁德时代', exchange: 'SZ' },
  { code: '601012', name: '隆基绿能', exchange: 'SH' },
  { code: '300274', name: '阳光电源', exchange: 'SZ' },
  { code: '002129', name: 'TCL中环', exchange: 'SZ' },
  { code: '002459', name: '晶澳科技', exchange: 'SZ' },
  { code: '600438', name: '通威股份', exchange: 'SH' },
  { code: '300014', name: '亿纬锂能', exchange: 'SZ' },
  { code: '002050', name: '三花智控', exchange: 'SZ' },
  { code: '601877', name: '正泰电器', exchange: 'SH' },
  { code: '600089', name: '特变电工', exchange: 'SH' },
];

/** 申万一级行业（SW2021）固定展示顺序，仅用于排序；实际分类以抓取结果为准。 */
export const SW_L1_ORDER = [
  '农林牧渔',
  '基础化工',
  '钢铁',
  '有色金属',
  '电子',
  '汽车',
  '家用电器',
  '食品饮料',
  '纺织服饰',
  '轻工制造',
  '医药生物',
  '公用事业',
  '交通运输',
  '房地产',
  '商贸零售',
  '社会服务',
  '综合',
  '建筑材料',
  '建筑装饰',
  '电力设备',
  '国防军工',
  '计算机',
  '传媒',
  '通信',
  '银行',
  '非银金融',
  '机械设备',
  '煤炭',
  '石油石化',
  '环保',
  '美容护理',
];

export const UNCLASSIFIED_INDUSTRY = '未分类（申万分类缺失）';

export function poolCodes() {
  return STOCK_POOL.map((item) => item.code);
}

export function listedBoardOf(code, exchange) {
  if (/^688/.test(code)) return `${exchange === 'SH' ? '上交所' : '深交所'}科创板`;
  if (/^30/.test(code)) return '深交所创业板';
  if (/^8|^4/.test(code)) return '北交所';
  return `${exchange === 'SH' ? '上交所' : '深交所'}主板`;
}

export function sortIndustries(industries) {
  const known = SW_L1_ORDER.filter((item) => industries.includes(item));
  const extra = industries.filter((item) => !SW_L1_ORDER.includes(item)).sort();
  return [...known, ...extra];
}
