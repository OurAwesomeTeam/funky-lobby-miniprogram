// Static form enums only. User-visible app data comes from cloud functions.

const USER = {
  nickName: '',
  initial: '·',
  avatar: null,
  upcoming: 0,
  past: 0,
};

const HEART_GENDERS = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary_or_other', label: '非二元/其他' },
];
const HEART_SEEKING = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary_or_other', label: '非二元/其他' },
];
const HEART_LOCATIONS = [
  '上海 - 黄浦', '上海 - 徐汇', '上海 - 长宁', '上海 - 静安',
  '上海 - 普陀', '上海 - 浦东', '上海 - 闵行', '上海 - 松江',
  '杭州 - 西湖', '杭州 - 上城', '北京 - 朝阳', '北京 - 海淀',
  '广州 - 天河', '深圳 - 南山', '成都 - 锦江', '其他城市',
];
const HEART_HOMETOWNS = [
  '暂不填写', '上海', '北京', '杭州', '广州', '深圳', '成都',
  '南京', '苏州', '武汉', '西安', '海外', '其他',
];
const HEART_DATING_GOALS = [
  '认真恋爱，奔结婚',
  '轻松约会，随缘相处',
  '同城探店，喝酒结伴',
  '暂时观望，随便聊聊',
];
const HEART_EDUCATIONS = ['高中及以下', '大专', '本科', '硕士', '博士'];
const HEART_INDUSTRIES = [
  '互联网', '金融', '教育', '餐饮', '自媒体', '医护',
  '体制', '自由职业', '其他',
];
const HEART_MBTI = [
  'INTJ', 'INTP', 'ENTJ', 'ENTP',
  'INFJ', 'INFP', 'ENFJ', 'ENFP',
  'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ',
  'ISTP', 'ISFP', 'ESTP', 'ESFP',
];
const HEART_LIVING_STYLES = ['暂不填写', '独居', '合租', '和家人同住'];
const HEART_RELATIONSHIP_STATUS = ['暂不填写', '未婚', '离异', '丧偶'];
const HEART_CHILDREN_STATUS = ['暂不填写', '无子女', '有子女不同住', '子女共同居住'];
const HEART_INCOMES = ['暂不公开', '5k 以下', '5k-1w', '1w-3w', '3w-5w', '5w 以上'];
const HEART_STORE_VISITS = ['暂不填写', '从未到店', '到访 1-3 次', '资深老客'];
const HEART_STORE_TIMES = ['工作日晚间', '周末白天', '周末深夜'];
const HEART_SMOKING = ['暂不填写', '不抽烟', '偶尔应酬抽烟', '日常抽烟'];
const HEART_DRINKING = ['暂不填写', '滴酒不沾', '周末小酌', '经常饮酒聚会'];
const HEART_FITNESS = ['暂不填写', '几乎不运动', '偶尔运动', '规律健身撸铁'];
const HEART_PETS = ['无宠物', '养猫', '养狗', '其他宠物'];
const HEART_LANGUAGES = ['普通话', '英语', '日语', '韩语', '其他小语种'];
const HEART_MARRIAGE_PLANS = ['暂不填写', '暂无结婚生子计划', '1-3 年内考虑结婚', '丁克不生育'];
const HEART_PARTNER_QUALITIES = ['幽默', '专一', '上进', '三观契合', '细心', '顾家', '情绪稳定', '颜值合眼缘'];
const HEART_INTEREST_GROUPS = [
  { title: '吃喝休闲', items: ['咖啡探店', '精酿品酒', '下厨做饭', '火锅美食'] },
  { title: '文娱', items: ['看电影', '话剧 live', '追剧', '看书'] },
  { title: '运动', items: ['徒步露营', '球类', '滑雪潜水'] },
  { title: '娱乐', items: ['自驾旅行', '桌游', '主机游戏', '酒馆小聚'] },
];

module.exports = {
  USER,
  HEART_GENDERS, HEART_SEEKING,
  HEART_LOCATIONS, HEART_HOMETOWNS, HEART_DATING_GOALS,
  HEART_EDUCATIONS, HEART_INDUSTRIES, HEART_MBTI,
  HEART_LIVING_STYLES, HEART_RELATIONSHIP_STATUS, HEART_CHILDREN_STATUS,
  HEART_INCOMES, HEART_STORE_VISITS, HEART_STORE_TIMES,
  HEART_SMOKING, HEART_DRINKING, HEART_FITNESS, HEART_PETS,
  HEART_LANGUAGES, HEART_MARRIAGE_PLANS, HEART_PARTNER_QUALITIES,
  HEART_INTEREST_GROUPS,
};
